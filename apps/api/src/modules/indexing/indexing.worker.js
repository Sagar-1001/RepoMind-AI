import { Worker, UnrecoverableError } from 'bullmq';
import { AppError } from '../../common/errors.js';
import { logger } from '../../common/logger.js';
import { env } from '../../config/env.js';
import { createRedisConnection } from '../../config/redis.js';
import { fetchBlobText } from '../github/github.client.js';
import { getGithubTokenForUser } from '../auth/auth.service.js';
import { Repository } from '../repositories/repository.model.js';
import { RepoFile } from '../repositories/repo-file.model.js';
import { FileAnalysis } from '../analysis/file-analysis.model.js';
import { IndexedFile } from './indexed-file.model.js';
import { chunkFile, toEmbeddingText } from './chunker.js';
import { embedDocuments } from './embedder.js';
import { ensureCollection, upsertChunks, deleteOldVersions, deleteFile } from './vector-store.js';
import { INDEX_QUEUE_NAME, INDEXER_VERSION } from './indexing.constants.js';

const MAX_FILES = 1500; // protects against huge repositories
const PERMANENT_STATUS = [401, 404];
// Non-code files worth indexing: dependencies, CI workflows, Docker, docs
const CONFIG_FILE = /(^|\/)(package\.json|Dockerfile|docker-compose\.ya?ml)$|^\.github\/workflows\/[^/]+\.ya?ml$|\.md$/i;

export async function processIndexing(job) {
  const repo = await Repository.findById(job.data.repositoryId);
  if (!repo) return;

  await Repository.updateOne({ _id: repo._id }, { $set: { indexStatus: 'indexing', indexError: null } });

  try {
    await ensureCollection();
    const token = await getGithubTokenForUser(repo.userId);

    // Decide what to index: analysed JS/TS files (with symbols) plus config/doc files (plain text)
    const files = await RepoFile.find({ repositoryId: repo._id }).select('path sha language').lean();
    const analyses = await FileAnalysis.find({ repositoryId: repo._id }).select('path sha functions classes').lean();
    const analysisByPath = new Map(analyses.map((a) => [a.path, a]));

    const targets = [];
    for (const f of files) {
      const a = analysisByPath.get(f.path);
      if (a && a.sha === f.sha) targets.push({ file: f, symbols: { functions: a.functions, classes: a.classes } });
      else if (!a && CONFIG_FILE.test(f.path)) targets.push({ file: f, symbols: null });
    }
    const capped = targets.length > MAX_FILES;
    const toProcess = capped ? targets.slice(0, MAX_FILES) : targets;

    const existing = new Map(
      (await IndexedFile.find({ repositoryId: repo._id }).lean()).map((f) => [f.path, f]),
    );

    const run = { total: targets.length, indexed: 0, cached: 0, failed: 0, chunksCreated: 0, capped };

    for (const { file, symbols } of toProcess) {
      const prev = existing.get(file.path);
      if (
        prev &&
        prev.sha === file.sha &&
        prev.indexerVersion === INDEXER_VERSION &&
        prev.embeddingModel === env.EMBEDDING_MODEL
      ) {
        run.cached++;
        continue;
      }

      let text;
      try {
        text = await fetchBlobText(repo.fullName, file.sha, token);
      } catch (err) {
        // Auth and rate-limit problems affect every file: abort so the job can retry
        if (err instanceof AppError && [401, 429].includes(err.statusCode)) throw err;
        logger.warn({ path: file.path, err: err.message }, 'Could not download file for indexing');
        run.failed++;
        continue;
      }

      const chunks = chunkFile({ path: file.path, language: file.language, text, symbols });

      if (chunks.length > 0) {
        const vectors = await embedDocuments(chunks.map(toEmbeddingText));
        await upsertChunks(repo._id, file.sha, chunks, vectors); // new data first...
      }
      await deleteOldVersions(repo._id, file.path, file.sha); // ...then remove the old version

      await IndexedFile.updateOne(
        { repositoryId: repo._id, path: file.path },
        {
          $set: {
            sha: file.sha,
            indexerVersion: INDEXER_VERSION,
            embeddingModel: env.EMBEDDING_MODEL,
            chunkCount: chunks.length,
          },
        },
        { upsert: true },
      );
      run.indexed++;
      run.chunksCreated += chunks.length;
    }

    // Remove vectors of files that were deleted from the repo (or are no longer indexable)
    const currentPaths = new Set(targets.map((t) => t.file.path));
    for (const path of existing.keys()) {
      if (!currentPaths.has(path)) {
        await deleteFile(repo._id, path);
        await IndexedFile.deleteOne({ repositoryId: repo._id, path });
      }
    }

    const [totals] = await IndexedFile.aggregate([
      { $match: { repositoryId: repo._id } },
      { $group: { _id: null, files: { $sum: 1 }, chunks: { $sum: '$chunkCount' } } },
    ]);

    await Repository.updateOne(
      { _id: repo._id },
      {
        $set: {
          indexStatus: 'completed',
          indexError: null,
          indexedAt: new Date(),
          indexStats: { files: totals?.files ?? 0, chunks: totals?.chunks ?? 0, ...run },
        },
      },
    );
  } catch (err) {
    const permanent = err instanceof AppError && PERMANENT_STATUS.includes(err.statusCode);
    const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);

    if (!(err instanceof AppError)) logger.error({ err }, 'Indexing error');
    if (permanent || lastAttempt) {
      await Repository.updateOne(
        { _id: repo._id },
        {
          $set: {
            indexStatus: 'failed',
            indexError: err instanceof AppError ? err.message : 'Indexing failed unexpectedly',
          },
        },
      );
    }
    if (permanent) throw new UnrecoverableError(err.message);
    throw err;
  }
}

export function createIndexingWorker() {
  const worker = new Worker(INDEX_QUEUE_NAME, processIndexing, {
    connection: createRedisConnection({ forWorker: true }),
    concurrency: 1, // embedding is CPU heavy
  });
  worker.on('completed', (job) => logger.info({ jobId: job.id }, 'Indexing completed'));
  worker.on('failed', (job, err) => logger.warn({ jobId: job?.id, err: err.message }, 'Indexing attempt failed'));
  worker.on('error', (err) => logger.error({ err: err.message }, 'Indexing worker error'));
  return worker;
}