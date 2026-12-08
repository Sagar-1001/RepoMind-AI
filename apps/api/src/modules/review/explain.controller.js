import { z } from 'zod';
import { AppError } from '../../common/errors.js';
import * as repoService from '../repositories/repositories.service.js';
import { explainFinding } from './explain.service.js';

// zod accepts only plain strings and numbers here, so query-operator objects are rejected
const bodySchema = z.object({
  path: z.string().min(1).max(500),
  ruleId: z.string().min(1).max(100),
  line: z.coerce.number().int().min(1).max(1_000_000),
  column: z.coerce.number().int().min(0).max(100_000).optional(),
});

export const explain = async (req, res) => {
  const repo = await repoService.getOwnedRepository(req.userId, req.params.id); // ownership first
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) {
    throw new AppError(400, 'path, ruleId and line are required', 'VALIDATION_ERROR');
  }
  res.json(await explainFinding(repo, req.userId, parsed.data));
};