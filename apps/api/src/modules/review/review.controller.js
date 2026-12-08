import { z } from 'zod';
import { AppError } from '../../common/errors.js';
import { Repository } from '../repositories/repository.model.js';
import * as repoService from '../repositories/repositories.service.js';
import { FileReview } from './file-review.model.js';
import { requestReview } from './review.service.js';

const reviewPayload = (r) => ({
  status: r.reviewStatus,
  error: r.reviewError,
  reviewedAt: r.reviewedAt,
  stats: r.reviewStats,
});

// Status and totals, plus the 10 files with the most findings
export const getReview = async (req, res) => {
  const repo = await repoService.getOwnedRepository(req.userId, req.params.id); // ownership first

  const topFiles = await FileReview.aggregate([
    { $match: { repositoryId: repo._id, total: { $gt: 0 } } },
    { $sort: { total: -1, path: 1 } },
    { $limit: 10 },
    { $project: { _id: 0, path: 1, total: 1, counts: 1 } },
  ]);

  res.json({ ...reviewPayload(repo), topFiles });
};

export const startReview = async (req, res) => {
  const repo = await repoService.getOwnedRepository(req.userId, req.params.id);
  if (repo.scanStatus !== 'completed') {
    throw new AppError(409, 'Scan must complete before a review', 'SCAN_NOT_COMPLETE');
  }
  const started = await requestReview(repo._id);
  if (!started) throw new AppError(409, 'A review is already in progress', 'REVIEW_IN_PROGRESS');
  res.status(202).json(reviewPayload(await Repository.findById(repo._id)));
};

const findingsQuerySchema = z.object({
  severity: z.enum(['error', 'warning']).optional(),
  category: z.enum(['bug', 'quality', 'security']).optional(),
  path: z.string().min(1).max(500).optional(),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const listFindings = async (req, res) => {
  const repo = await repoService.getOwnedRepository(req.userId, req.params.id); // ownership first

  const parsed = findingsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    throw new AppError(
      400,
      'Invalid query: severity is error|warning, category is bug|quality|security, limit is 1-100',
      'VALIDATION_ERROR',
    );
  }
  const { severity, category, path, page, limit } = parsed.data;

  const fileMatch = { repositoryId: repo._id, total: { $gt: 0 } };
  if (path) fileMatch.path = path; // zod guarantees a plain string here, never an operator object

  const findingMatch = {};
  if (severity) findingMatch['finding.severity'] = severity;
  if (category) findingMatch['finding.category'] = category;

  const pipeline = [
    { $match: fileMatch },
    { $unwind: '$findings' },
    { $project: { _id: 0, path: 1, finding: '$findings' } },
    ...(Object.keys(findingMatch).length ? [{ $match: findingMatch }] : []),
    { $sort: { 'finding.severity': 1, path: 1, 'finding.line': 1, 'finding.column': 1 } }, // errors before warnings
    {
      $facet: {
        items: [{ $skip: (page - 1) * limit }, { $limit: limit }],
        total: [{ $count: 'n' }],
      },
    },
  ];

  const [result] = await FileReview.aggregate(pipeline);
  const total = result?.total[0]?.n ?? 0;

  res.json({
    total,
    page,
    limit,
    findings: (result?.items ?? []).map((i) => ({
      path: i.path,
      ...i.finding,
      source: 'eslint', // verified: found by a static analysis tool, not suggested by an AI
    })),
  });
};