import { z } from 'zod';
import { AppError } from '../../common/errors.js';
import { githubFetch } from '../github/github.client.js';
import { getGithubTokenForUser } from '../auth/auth.service.js';
import { Repository } from './repository.model.js';
import { RepoFile } from './repo-file.model.js';
import * as service from './repositories.service.js';
import { FileAnalysis } from '../analysis/file-analysis.model.js';
import { requestAnalysis } from '../analysis/analysis.service.js';
import { requestIndexing, searchRepository } from '../indexing/indexing.service.js';
import { askRepository } from '../assistant/assistant.service.js';

// Only expose what the frontend needs
const toDto = (r) => ({
  id: r.id,
  fullName: r.fullName,
  private: r.private,
  language: r.language,
  defaultBranch: r.defaultBranch,
  scanStatus: r.scanStatus,
  scanError: r.scanError,
  fileCount: r.fileCount,
  skippedCount: r.skippedCount,
  skipSummary: r.skipSummary,
  truncated: r.truncated,
  lastScannedAt: r.lastScannedAt,
  analysisStatus: r.analysisStatus,
  analysisError: r.analysisError,
  analysisStats: r.analysisStats,
  analyzedAt: r.analyzedAt,
  indexStatus: r.indexStatus,
  indexError: r.indexError,
  indexStats: r.indexStats,
  indexedAt: r.indexedAt,
  reviewStatus: r.reviewStatus,
  reviewError: r.reviewError,
  reviewStats: r.reviewStats,
  reviewedAt: r.reviewedAt,
});

// GitHub repos the user COULD connect (from Stage 1)
export const listRepositories = async (req, res) => {
  const token = await getGithubTokenForUser(req.userId);
  const repos = await githubFetch(
    '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member',
    token,
  );
  res.json(
    repos.map((r) => ({
      githubId: r.id,
      fullName: r.full_name,
      private: r.private,
      description: r.description,
      language: r.language,
      defaultBranch: r.default_branch,
      updatedAt: r.updated_at,
      archived: r.archived,
    })),
  );
};

// Strict format: this string goes into a GitHub URL, so it must not allow ../ or ? tricks
const connectSchema = z.object({
  fullName: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
});

export const connect = async (req, res) => {
  const parsed = connectSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new AppError(400, 'fullName must look like "owner/repo"', 'VALIDATION_ERROR');
  }
  const repo = await service.connectRepository(req.userId, parsed.data.fullName);
  res.status(202).json(toDto(repo)); // 202 = accepted, work continues in the background
};

export const listConnected = async (req, res) => {
  const repos = await Repository.find({ userId: req.userId }).sort({ updatedAt: -1 });
  res.json(repos.map(toDto));
};

export const getOne = async (req, res) => {
  const repo = await service.getOwnedRepository(req.userId, req.params.id);
  res.json(toDto(repo));
};

export const rescan = async (req, res) => {
  const repo = await service.getOwnedRepository(req.userId, req.params.id);
  const started = await service.requestScan(repo._id);
  if (!started) throw new AppError(409, 'A scan is already in progress', 'SCAN_IN_PROGRESS');
  res.status(202).json(toDto(await Repository.findById(repo._id)));
};

export const listFiles = async (req, res) => {
  const repo = await service.getOwnedRepository(req.userId, req.params.id);

  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));

  const filter = { repositoryId: repo._id };
  // typeof check blocks query-operator injection like ?language[$ne]=x
  if (typeof req.query.language === 'string') filter.language = req.query.language;

  const [total, files] = await Promise.all([
    RepoFile.countDocuments(filter),
    RepoFile.find(filter).sort({ path: 1 }).skip((page - 1) * limit).limit(limit),
  ]);

  res.json({
    total,
    page,
    limit,
    files: files.map((f) => ({ path: f.path, size: f.size, language: f.language, sha: f.sha })),
  });
};

export const analyze = async (req, res) => {
  const repo = await service.getOwnedRepository(req.userId, req.params.id);
  if (repo.scanStatus !== 'completed') {
    throw new AppError(409, 'Scan must complete before analysis', 'SCAN_NOT_COMPLETE');
  }
  const started = await requestAnalysis(repo._id);
  if (!started) throw new AppError(409, 'An analysis is already in progress', 'ANALYSIS_IN_PROGRESS');
  res.status(202).json(toDto(await Repository.findById(repo._id)));
};

export const getSymbols = async (req, res) => {
  const repo = await service.getOwnedRepository(req.userId, req.params.id);
  if (typeof req.query.path !== 'string') {
    throw new AppError(400, 'Query parameter "path" is required', 'VALIDATION_ERROR');
  }
  const a = await FileAnalysis.findOne({ repositoryId: repo._id, path: req.query.path }).lean();
  if (!a) throw new AppError(404, 'No analysis for that file', 'NOT_FOUND');

  res.json({
    path: a.path,
    language: a.language,
    lineCount: a.lineCount,
    hasSyntaxErrors: a.hasSyntaxErrors,
    parseError: a.parseError,
    imports: a.imports,
    exports: a.exports,
    functions: a.functions,
    classes: a.classes,
    routes: a.routes,
  });
};

export const listRoutes = async (req, res) => {
  const repo = await service.getOwnedRepository(req.userId, req.params.id);
  const includeLow = req.query.all === 'true';

  const docs = await FileAnalysis.find({ repositoryId: repo._id, 'routes.0': { $exists: true } })
    .select('path routes')
    .lean();

  const routes = docs
    .flatMap((d) => d.routes.map((r) => ({ file: d.path, ...r })))
    .filter((r) => includeLow || r.confidence === 'high')
    .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);

  res.json({ total: routes.length, includesLowConfidence: includeLow, routes });
};

export const indexRepo = async (req, res) => {
  const repo = await service.getOwnedRepository(req.userId, req.params.id);
  if (repo.analysisStatus !== 'completed') {
    throw new AppError(409, 'Analysis must complete before indexing', 'ANALYSIS_NOT_COMPLETE');
  }
  const started = await requestIndexing(repo._id);
  if (!started) throw new AppError(409, 'Indexing is already in progress', 'INDEXING_IN_PROGRESS');
  res.status(202).json(toDto(await Repository.findById(repo._id)));
};

const searchSchema = z.object({
  q: z.string().trim().min(2).max(500),
  limit: z.coerce.number().int().min(1).max(10).default(5),
});

// Debug retrieval endpoint: no LLM, just "which chunks match this question?"
export const search = async (req, res) => {
  const repo = await service.getOwnedRepository(req.userId, req.params.id); // ownership first
  const parsed = searchSchema.safeParse(req.query);
  if (!parsed.success) {
    throw new AppError(400, 'q (2-500 chars) is required; limit must be 1-10', 'VALIDATION_ERROR');
  }
  if (!repo.indexedAt) {
    throw new AppError(409, 'Repository is not indexed yet', 'NOT_INDEXED');
  }
  const results = await searchRepository(repo, parsed.data.q, parsed.data.limit);
  res.json({
    query: parsed.data.q,
    indexedAt: repo.indexedAt,
    results: results.map((r) => ({ ...r, text: r.text.slice(0, 2000) })),
  });
};

const askSchema = z.object({
  question: z.string().trim().min(3).max(500),
});

// RAG assistant: retrieve chunks, ask the LLM, return an answer with validated citations
export const ask = async (req, res) => {
  const repo = await service.getOwnedRepository(req.userId, req.params.id); // ownership first
  const parsed = askSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new AppError(400, 'question (3-500 chars) is required', 'VALIDATION_ERROR');
  }
  if (!repo.indexedAt) {
    throw new AppError(409, 'Repository is not indexed yet', 'NOT_INDEXED');
  }
  res.json(await askRepository(repo, parsed.data.question));
};