import { Worker, UnrecoverableError } from 'bullmq';
import { AppError } from '../../common/errors.js';
import { logger } from '../../common/logger.js';
import { createRedisConnection } from '../../config/redis.js';
import { fetchBlobText } from '../github/github.client.js';
import { getGithubTokenForUser } from '../auth/auth.service.js';
import { Repository } from '../repositories/repository.model.js';
import { RepoFile } from '../repositories/repo-file.model.js';
import { FileReview } from './file-review.model.js';
import { lintSource } from './lint-file.js';
import { countFindings } from './findings-utils.js';
import { requestCicd } from '../cicd/cicd.service.js';
import {
  REVIEW_QUEUE_NAME,
  REVIEWER_VERSION,
  REVIEWABLE_EXTENSIONS,
  MAX_REVIEW_FILE_BYTES,
} from './review.constants.js';

const FETCH_CONCURRENCY = 5; // be polite to the GitHub API
const MAX_FILES = 2000; // protects against huge repositories
const PERMANENT_STATUS = [401, 404];

const REVIEWABLE_PATH = new RegExp(`\\.(${REVIEWABLE_EXTENSIONS.join('|')})$`, 'i');
const MINIFIED_PATH = /\.min\.(js|mjs|cjs)$/i;

// Runs `fn` over items with limited parallelism. If one task throws, the others stop picking new work.
async function mapWithConcurrency(items, limit, fn) {
  let next = 0;
  let aborted = false;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!aborted) {
      const i = next++; // safe: JS is single-threaded, no await between read and increment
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

async function summarize(repositoryId) {
  const [t] = await FileReview.aggregate([
    { $match: { repositoryId } },
    {
      $group: {
        _id: null,
        files: { $sum: 1 },
        filesWithFindings: { $sum: { $cond: [{ $gt: ['$total', 0] }, 1, 0] } },
        findings: { $sum: '$total' },
        errors: { $sum: '$counts.errors' },
        warnings: { $sum: '$counts.warnings' },
        bug: { $sum: '$counts.bug' },
        quality: { $sum: '$counts.quality' },
        security: { $sum: '$counts.security' },
      },
    },
  ]);
  if (!t) {
    return { files: 0, filesWithFindings: 0, findings: 0, errors: 0, warnings: 0, bug: 0, quality: 0, security: 0 };
  }
  const { _id, ...totals } = t; // drop the harmless "_id: null"
  return totals;
}

export async function processReview(job) {
  const repo = await Repository.findById(job.data.repositoryId);
  if (!repo) return;

  await Repository.updateOne({ _id: repo._id }, { $set: { reviewStatus: 'reviewing', reviewError: null } });

  try {
    const token = await getGithubTokenForUser(repo.userId);

    const candidates = await RepoFile.find({ repositoryId: repo._id }).select('path sha size language').lean();
    const reviewable = candidates.filter((f) => REVIEWABLE_PATH.test(f.path) && !MINIFIED_PATH.test(f.path));
    const eligible = reviewable.filter((f) => (f.size ?? 0) <= MAX_REVIEW_FILE_BYTES);
    const capped = eligible.length > MAX_FILES;
    const toProcess = capped ? eligible.slice(0, MAX_FILES) : eligible;

    const existing = new Map(
      (await FileReview.find({ repositoryId: repo._id }).select('path sha reviewerVersion').lean()).map((r) => [r.path, r]),
    );

    const run = {
      total: reviewable.length,
      reviewed: 0,
      cached: 0,
      skippedLarge: reviewable.length - eligible.length,
      failed: 0,
      capped,
    };

    await mapWithConcurrency(toProcess, FETCH_CONCURRENCY, async (file) => {
      const prev = existing.get(file.path);
      if (prev && prev.sha === file.sha && prev.reviewerVersion === REVIEWER_VERSION) {
        run.cached++;
        return;
      }

      // 1) download the file by its blob SHA
      let source;
      try {
        source = await fetchBlobText(repo.fullName, file.sha, token);
      } catch (err) {
        // Auth and rate-limit problems affect every file: abort the job so it can retry.
        if (err instanceof AppError && [401, 429].includes(err.statusCode)) throw err;
        logger.warn({ path: file.path, err: err.message }, 'Could not download file for review');
        run.failed++;
        return; // nothing stored, so the next run retries this file
      }

      // 2) lint. One bad file must never fail the whole job.
      let findings;
      try {
        findings = lintSource(source, file.path);
      } catch (err) {
        logger.warn({ path: file.path, err: err.message }, 'Could not lint file');
        run.failed++;
        return;
      }

      await FileReview.updateOne(
        { repositoryId: repo._id, path: file.path },
        {
          $set: {
            sha: file.sha,
            language: file.language,
            reviewerVersion: REVIEWER_VERSION,
            total: findings.length,
            counts: countFindings(findings),
            findings,
          },
        },
        { upsert: true },
      );
      run.reviewed++;
    });

    // Remove reviews of files that were deleted, renamed, or became too large to review
    const currentPaths = new Set(eligible.map((f) => f.path));
    const stale = [...existing.keys()].filter((p) => !currentPaths.has(p));
    if (stale.length) await FileReview.deleteMany({ repositoryId: repo._id, path: { $in: stale } });

    const totals = await summarize(repo._id);

    await Repository.updateOne(
      { _id: repo._id },
      {
        $set: {
          reviewStatus: 'completed',
          reviewError: null,
          reviewedAt: new Date(),
          reviewStats: { ...totals, ...run },
        },
      },
    );

    // Hand over to the CI/CD check, which uses these review totals. A failure here must not fail the review.
    try {
      await requestCicd(repo._id);
    } catch (err) {
      logger.error({ err: err.message }, 'Could not queue CI/CD check');
    }
  } catch (err) {
    const permanent = err instanceof AppError && PERMANENT_STATUS.includes(err.statusCode);
    const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);

    if (permanent || lastAttempt) {
      await Repository.updateOne(
        { _id: repo._id },
        {
          $set: {
            reviewStatus: 'failed',
            // Only show our own safe messages, never raw internal errors
            reviewError: err instanceof AppError ? err.message : 'Review failed unexpectedly',
          },
        },
      );
    }
    if (permanent) throw new UnrecoverableError(err.message);
    throw err; // BullMQ will retry with backoff
  }
}

export function createReviewWorker() {
  const worker = new Worker(REVIEW_QUEUE_NAME, processReview, {
    connection: createRedisConnection({ forWorker: true }),
    concurrency: 1, // linting is CPU work and GitHub calls are rate limited
  });
  worker.on('completed', (job) => logger.info({ jobId: job.id }, 'Review completed'));
  worker.on('failed', (job, err) => logger.warn({ jobId: job?.id, err: err.message }, 'Review attempt failed'));
  worker.on('error', (err) => logger.error({ err: err.message }, 'Review worker error'));
  return worker;
}