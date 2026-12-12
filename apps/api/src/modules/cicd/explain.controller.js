import { z } from 'zod';
import { AppError } from '../../common/errors.js';
import * as repoService from '../repositories/repositories.service.js';
import { explainCicdRule } from './explain.service.js';

// zod accepts only a plain string here, so query-operator objects are rejected
const bodySchema = z.object({ ruleId: z.string().regex(/^[a-z-]{1,60}$/) });

export const explainCicd = async (req, res) => {
  const repo = await repoService.getOwnedRepository(req.userId, req.params.id); // ownership first
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) throw new AppError(400, 'ruleId is required', 'VALIDATION_ERROR');
  res.json(await explainCicdRule(repo, req.userId, parsed.data.ruleId));
};
