import crypto from 'crypto';
import { Worker, UnrecoverableError } from 'bullmq';
import { AppError } from '../../common/errors.js';
import { logger } from '../../common/logger.js';
import { createRedisConnection } from '../../config/redis.js';
import { githubFetch } from '../github/github.client.js';
import { getGithubTokenForUser } from '../auth/auth.service.js';
import { Repository } from '../repositories/repository.model.js';
import { RepoFile } from '../repositories/repo-file.model.js';
import { classifyFile } from './file-filter.js';
import { SCAN_QUEUE_NAME } from './scan.constants.js';
import { requestAnalysis } from '../analysis/analysis.service.js';

const BATCH_SIZE = 1000;
// These errors will never succeed on retry, so fail immediately
const PERMANENT_STATUS = [401, 404, 409];

export async function processScan(job) {
  const repo = await Repository.findById(job.data.repositoryId);
  if (!repo) return; // repo was removed while queued

  await Repository.updateOne({ _id: repo._id }, { $set: { scanStatus: 'scanning', scanError: null } });

  try {
    const token = await getGithubTokenForUser(repo.userId);

    // One request returns the entire file tree
    const tree = await githubFetch(
      `/repos/${repo.fullName}/git/trees/${encodeURIComponent(repo.defaultBranch)}?recursive=1`,
      token,
    );

    const scanId = crypto.randomUUID();
    const kept = [];
    const skipSummary = {};

    for (const item of tree.tree) {
      if (item.type !== 'blob') continue; // skip folders and submodules
      const result = classifyFile(item.path, item.size ?? 0);
      if (result.keep) {
        kept.push({ path: item.path, sha: item.sha, size: item.size ?? 0, ...result });
      } else {
        skipSummary[result.reason] = (skipSummary[result.reason] ?? 0) + 1;
      }
    }

    // Upsert, so running the same job twice gives the same result (idempotent)
    for (let i = 0; i < kept.length; i += BATCH_SIZE) {
      const ops = kept.slice(i, i + BATCH_SIZE).map((f) => ({
        updateOne: {
          filter: { repositoryId: repo._id, path: f.path },
          update: {
            $set: { sha: f.sha, size: f.size, language: f.language, extension: f.extension, scanId },
          },
          upsert: true,
        },
      }));
      await RepoFile.bulkWrite(ops, { ordered: false });
    }

    // Files deleted from GitHub since the last scan still carry an old scanId
    await RepoFile.deleteMany({ repositoryId: repo._id, scanId: { $ne: scanId } });

    await Repository.updateOne(
      { _id: repo._id },
      {
        $set: {
          scanStatus: 'completed',
          scanError: null,
          lastScannedAt: new Date(),
          fileCount: kept.length,
          skippedCount: Object.values(skipSummary).reduce((a, b) => a + b, 0),
          skipSummary,
          truncated: Boolean(tree.truncated),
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
            scanStatus: 'failed',
            // Only show our own safe messages, never raw internal errors
            scanError: err instanceof AppError ? err.message : 'Scan failed unexpectedly',
          },
        },
      );
    }
    if (permanent) throw new UnrecoverableError(err.message);
    throw err; // BullMQ will retry with backoff
  }

  // Scan succeeded, so hand over to analysis (which hands over to indexing when it finishes).
  // This sits outside the try/catch above on purpose: a queue problem here must not
  // mark a good scan as failed or make BullMQ re-run the whole scan.
  try {
    await requestAnalysis(repo._id);
  } catch (err) {
    logger.error({ repositoryId: String(repo._id), err: err.message }, 'Could not queue analysis after scan');
  }
}

export function createScanWorker() {
  const worker = new Worker(SCAN_QUEUE_NAME, processScan, {
    connection: createRedisConnection({ forWorker: true }),
    concurrency: 2,
  });
  worker.on('completed', (job) => logger.info({ jobId: job.id }, 'Scan completed'));
  worker.on('failed', (job, err) =>
    logger.warn({ jobId: job?.id, err: err.message }, 'Scan attempt failed'),
  );
  worker.on('error', (err) => logger.error({ err: err.message }, 'Worker error'));
  return worker;
}