import crypto from 'crypto';
import { Worker, UnrecoverableError } from 'bullmq';
import { AppError } from '../../common/errors.js';
import { logger } from '../../common/logger.js';
import { createRedisConnection } from '../../config/redis.js';
import { githubFetch, fetchBlobText } from '../github/github.client.js';
import { getGithubTokenForUser } from '../auth/auth.service.js';
import { Repository } from '../repositories/repository.model.js';
import { CicdReport } from './cicd-report.model.js';
import { parseWorkflow, invalidWorkflow } from './workflow-parse.js';
import { buildRepoFacts } from './repo-facts.js';
import { analyzeCicd } from './analyze.js';
import { CICD_QUEUE_NAME, CHECKER_VERSION, MAX_WORKFLOWS, MAX_PACKAGE_JSONS } from './cicd.constants.js';
const FETCH_CONCURRENCY = 5; // be polite to the GitHub API
const PERMANENT_STATUS = [401, 404];
const WORKFLOW_PATH = /^\.github\/workflows\/[^/]+\.ya?ml$/i;
const PACKAGE_PATH = /(?:^|\/)package\.json$/;

// Runs `fn` over items with limited parallelism. If one task throws, the others stop picking new work.
async function mapWithConcurrency(items, limit, fn) {
  let next = 0;
  let aborted = false;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!aborted) {
      const i = next++;
      if (i >= items.length) return;
      try {
        await fn(items[i]);
      } catch (err) {
        aborted = true;
        throw err;
      }
    }
  });
  await Promise.all(runners);
}
const sha1 = (value) => crypto.createHash('sha1').update(value).digest('hex');
export async function processCicd(job) {
  const repo = await Repository.findById(job.data.repositoryId);
  if (!repo) return;
  await Repository.updateOne({ _id: repo._id }, { $set: { cicdStatus: 'checking', cicdError: null } });
  try {
    const token = await getGithubTokenForUser(repo.userId);

    // One request returns the whole file tree (including lockfiles, which the scanner skips)
    const tree = await githubFetch(
      `/repos/${repo.fullName}/git/trees/${encodeURIComponent(repo.defaultBranch)}?recursive=1`,
      token,
    );
    const blobs = (tree.tree ?? []).filter((item) => item.type === 'blob');
    const paths = blobs.map((b) => b.path);
    const truncated = Boolean(tree.truncated);
    const workflowItems = blobs
      .filter((b) => WORKFLOW_PATH.test(b.path) && (b.size ?? 0) <= 1_000_000)
      .slice(0, MAX_WORKFLOWS);
    const packageItems = blobs
      .filter((b) => PACKAGE_PATH.test(b.path) && !/(?:^|\/)node_modules\//.test(b.path))
      .sort((a, b) => a.path.split('/').length - b.path.split('/').length)
      .slice(0, MAX_PACKAGE_JSONS);

    // Same inputs and same checker version give the same report, so skip the downloads
    const reviewKey = repo.reviewedAt
      ? [repo.reviewStats?.findings ?? 0, repo.reviewStats?.errors ?? 0, repo.reviewStats?.warnings ?? 0]
      : null;
    const inputsHash = sha1(
      JSON.stringify([
        CHECKER_VERSION,
        repo.private,
        repo.defaultBranch,
        truncated,
        workflowItems.map((w) => w.sha),
        packageItems.map((p) => p.sha),
        reviewKey,
        sha1(paths.join('\n')),
      ]),
    );
    const existing = await CicdReport.findOne({ repositoryId: repo._id })
      .select('inputsHash score grade counts workflows')
      .lean();
    if (existing?.inputsHash === inputsHash) {
      await Repository.updateOne(
        { _id: repo._id },
        {
          $set: {
            cicdStatus: 'completed',
            cicdError: null,
            cicdAt: new Date(),
            cicdStats: {
              score: existing.score,
              grade: existing.grade,
              passed: existing.counts?.passed ?? 0,
              warnings: existing.counts?.warning ?? 0,
              failed: existing.counts?.failed ?? 0,
              workflows: existing.workflows?.length ?? 0,
              cached: true,
            },
          },
        },
      );
      return;
    }

    // Download the workflow files and package.json files by blob SHA
    const texts = new Map();
    await mapWithConcurrency([...workflowItems, ...packageItems], FETCH_CONCURRENCY, async (item) => {
      try {
        texts.set(item.sha, await fetchBlobText(repo.fullName, item.sha, token));
      } catch (err) {
        // Auth and rate-limit problems affect every file: abort so the job can retry.
        if (err instanceof AppError && [401, 429].includes(err.statusCode)) throw err;
        logger.warn({ path: item.path, err: err.message }, 'Could not download file for CI/CD check');
        texts.set(item.sha, null);
      }
    });
    const workflows = workflowItems.map((w) => {
      const text = texts.get(w.sha);
      return text == null
        ? invalidWorkflow(w.path, w.sha, 1, 'Could not download this file from GitHub')
        : parseWorkflow(text, w.path, w.sha);
    });
    const packageJsons = packageItems.map((p) => {
      try {
        return { path: p.path, json: JSON.parse(texts.get(p.sha) ?? 'null') };
      } catch {
        return { path: p.path, json: null };
      }
    });
    const facts = buildRepoFacts({
      paths,
      truncated,
      packageJsons,
      isPrivate: repo.private,
      reviewStats: repo.reviewStats,
      reviewedAt: repo.reviewedAt,
    });
    const report = analyzeCicd({
      workflows,
      facts,
      repo: { private: repo.private, defaultBranch: repo.defaultBranch, fullName: repo.fullName },
    });
    await CicdReport.updateOne(
      { repositoryId: repo._id },
      {
        $set: {
          checkerVersion: report.checkerVersion,
          inputsHash,
          score: report.score,
          grade: report.grade,
          raw: report.raw,
          earned: report.earned,
          total: report.total,
          cap: report.cap,
          counts: report.counts,
          results: report.results,
          workflows: report.workflows,
          facts: report.facts,
          starter: report.starter,
        },
      },
      { upsert: true },
    );
    await Repository.updateOne(
      { _id: repo._id },
      {
        $set: {
          cicdStatus: 'completed',
          cicdError: null,
          cicdAt: new Date(),
          cicdStats: {
            score: report.score,
            grade: report.grade,
            passed: report.counts.passed,
            warnings: report.counts.warning,
            failed: report.counts.failed,
            workflows: workflows.length,
            cached: false,
          },
        },
      },
    );
  } catch (err) {
    const permanent = err instanceof AppError && PERMANENT_STATUS.includes(err.statusCode);
    const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    if (permanent || lastAttempt) {
      await Repository.updateOne(
        { _id: repo._id },
        {
          $set: {
            cicdStatus: 'failed',

            // Only show our own safe messages, never raw internal errors
            cicdError: err instanceof AppError ? err.message : 'CI/CD check failed unexpectedly',
          },
        },
      );
    }
    if (permanent) throw new UnrecoverableError(err.message);
    throw err; // BullMQ will retry with backoff
  }
}
export function createCicdWorker() {
  const worker = new Worker(CICD_QUEUE_NAME, processCicd, {
    connection: createRedisConnection({ forWorker: true }),
    concurrency: 1,
  });
  worker.on('completed', (job) => logger.info({ jobId: job.id }, 'CI/CD check completed'));
  worker.on('failed', (job, err) =>
    logger.warn({ jobId: job?.id, err: err.message }, 'CI/CD check attempt failed'),
  );
  worker.on('error', (err) => logger.error({ err: err.message }, 'CI/CD worker error'));
  return worker;
}
