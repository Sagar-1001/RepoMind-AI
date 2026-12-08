import { Worker, UnrecoverableError } from 'bullmq';
import { AppError } from '../../common/errors.js';
import { logger } from '../../common/logger.js';
import { createRedisConnection } from '../../config/redis.js';
import { githubFetch } from '../github/github.client.js';
import { getGithubTokenForUser } from '../auth/auth.service.js';
import { Repository } from '../repositories/repository.model.js';
import { RepoFile } from '../repositories/repo-file.model.js';
import { FileAnalysis } from './file-analysis.model.js';
import { analyzeSource, ANALYZER_VERSION } from './parser/analyze-file.js';
import { grammarForPath } from './parser/parser.js';
import { resolveImport } from './parser/resolve-imports.js';
import { ANALYSIS_QUEUE_NAME } from './analysis.constants.js';
import { requestIndexing } from '../indexing/indexing.service.js';
import { requestReview } from '../review/review.service.js';

const FETCH_CONCURRENCY = 5; // be polite to the GitHub API
const MAX_FILES = 2000; // protects against huge repositories
const PERMANENT_STATUS = [401, 404];
const EMPTY = { imports: [], exports: [], functions: [], classes: [], routes: [] };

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

// Runs after all files are analysed, because it needs the complete file list
async function resolveRepositoryImports(repositoryId) {
  const allFiles = await RepoFile.find({ repositoryId }).select('path').lean();
  const fileSet = new Set(allFiles.map((f) => f.path));
  const analyses = await FileAnalysis.find({ repositoryId }).select('path imports').lean();

  const ops = [];
  for (const a of analyses) {
    let changed = false;
    const imports = a.imports.map((imp) => {
      const r = resolveImport(a.path, imp.source, fileSet);
      if (
        imp.type !== r.type ||
        (imp.package ?? null) !== (r.package ?? null) ||
        (imp.resolvedPath ?? null) !== (r.resolvedPath ?? null)
      ) {
        changed = true;
      }
      return { ...imp, type: r.type, package: r.package ?? null, resolvedPath: r.resolvedPath ?? null };
    });
    if (changed) ops.push({ updateOne: { filter: { _id: a._id }, update: { $set: { imports } } } });
  }
  for (let i = 0; i < ops.length; i += 500) {
    await FileAnalysis.bulkWrite(ops.slice(i, i + 500), { ordered: false });
  }
}

async function summarize(repositoryId) {
  const [t] = await FileAnalysis.aggregate([
    { $match: { repositoryId } },
    {
      $group: {
        _id: null,
        files: { $sum: 1 },
        functions: { $sum: { $size: { $ifNull: ['$functions', []] } } },
        classes: { $sum: { $size: { $ifNull: ['$classes', []] } } },
        routes: { $sum: { $size: { $ifNull: ['$routes', []] } } },
        imports: { $sum: { $size: { $ifNull: ['$imports', []] } } },
        syntaxErrors: { $sum: { $cond: ['$hasSyntaxErrors', 1, 0] } },
      },
    },
  ]);
  if (!t) return { files: 0, functions: 0, classes: 0, routes: 0, imports: 0, syntaxErrors: 0 };
  const { _id, ...totals } = t; // drop the harmless "_id: null"
  return totals;
}

export async function processAnalysis(job) {
  const repo = await Repository.findById(job.data.repositoryId);
  if (!repo) return;

  await Repository.updateOne(
    { _id: repo._id },
    { $set: { analysisStatus: 'analyzing', analysisError: null } },
  );

  try {
    const token = await getGithubTokenForUser(repo.userId);

    const candidates = await RepoFile.find({
      repositoryId: repo._id,
      language: { $in: ['JavaScript', 'TypeScript'] },
    })
      .select('path sha language')
      .lean();
    const files = candidates.filter((f) => grammarForPath(f.path));
    const capped = files.length > MAX_FILES;
    const toProcess = capped ? files.slice(0, MAX_FILES) : files;

    const existing = new Map(
      (await FileAnalysis.find({ repositoryId: repo._id }).select('path sha analyzerVersion').lean()).map((a) => [a.path, a]),
    );

    const run = { total: files.length, analyzed: 0, cached: 0, failed: 0, capped };

    await mapWithConcurrency(toProcess, FETCH_CONCURRENCY, async (file) => {
      const prev = existing.get(file.path);
      if (prev && prev.sha === file.sha && prev.analyzerVersion === ANALYZER_VERSION) {
        run.cached++;
        return;
      }

      // 1) download the file by its blob SHA
      let source;
      try {
        const blob = await githubFetch(`/repos/${repo.fullName}/git/blobs/${file.sha}`, token);
        source = blob.encoding === 'base64' ? Buffer.from(blob.content, 'base64').toString('utf8') : String(blob.content);
      } catch (err) {
        // Auth and rate-limit problems affect every file: abort the job so it can retry.
        if (err instanceof AppError && [401, 429].includes(err.statusCode)) throw err;
        logger.warn({ path: file.path, err: err.message }, 'Could not download file');
        run.failed++;
        return; // nothing stored, so the next run retries this file
      }

      // 2) parse. A bad file must never fail the whole job.
      let analysis;
      try {
        analysis = await analyzeSource(file.path, source);
      } catch (err) {
        logger.warn({ path: file.path, err: err.message }, 'Could not parse file');
        analysis = { ...EMPTY, hasSyntaxErrors: false, depthLimited: false, lineCount: 0, parseError: 'Could not parse file' };
        run.failed++;
      }

      await FileAnalysis.updateOne(
        { repositoryId: repo._id, path: file.path },
        { $set: { ...analysis, sha: file.sha, language: file.language, analyzerVersion: ANALYZER_VERSION } },
        { upsert: true },
      );
      run.analyzed++;
    });

    // Remove analyses of files that were deleted from the repo
    const currentPaths = new Set(files.map((f) => f.path));
    const stale = [...existing.keys()].filter((p) => !currentPaths.has(p));
    if (stale.length) await FileAnalysis.deleteMany({ repositoryId: repo._id, path: { $in: stale } });

    await resolveRepositoryImports(repo._id);
    const totals = await summarize(repo._id);

    await Repository.updateOne(
      { _id: repo._id },
      {
        $set: {
          analysisStatus: 'completed',
          analysisError: null,
          analyzedAt: new Date(),
          analysisStats: { ...totals, ...run },
        },
      },
    );

    // Start the indexing stage. A failure here must not mark the analysis as failed.
    try {
      await requestIndexing(repo._id);
    } catch (err) {
      logger.error({ err: err.message }, 'Could not queue indexing');
    }

    // Start the code review stage. It runs next to indexing and needs only the scanned file list.
    try {
      await requestReview(repo._id);
    } catch (err) {
      logger.error({ err: err.message }, 'Could not queue review');
    }
  } catch (err) {
    const permanent = err instanceof AppError && PERMANENT_STATUS.includes(err.statusCode);
    const lastAttempt = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);

    if (permanent || lastAttempt) {
      await Repository.updateOne(
        { _id: repo._id },
        {
          $set: {
            analysisStatus: 'failed',
            analysisError: err instanceof AppError ? err.message : 'Analysis failed unexpectedly',
          },
        },
      );
    }
    if (permanent) throw new UnrecoverableError(err.message);
    throw err;
  }
}

export function createAnalysisWorker() {
  const worker = new Worker(ANALYSIS_QUEUE_NAME, processAnalysis, {
    connection: createRedisConnection({ forWorker: true }),
    concurrency: 1, // parsing is CPU work and GitHub calls are rate limited
  });
  worker.on('completed', (job) => logger.info({ jobId: job.id }, 'Analysis completed'));
  worker.on('failed', (job, err) => logger.warn({ jobId: job?.id, err: err.message }, 'Analysis attempt failed'));
  worker.on('error', (err) => logger.error({ err: err.message }, 'Analysis worker error'));
  return worker;
}