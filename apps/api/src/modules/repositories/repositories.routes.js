import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../../common/middleware/require-auth.js';
import * as c from './repositories.controller.js';
import { getFile } from './repository-file.controller.js';
import { getReview, startReview, listFindings } from '../review/review.controller.js';
import { explain } from '../review/explain.controller.js';
import { getCicd, startCicd } from '../cicd/cicd.controller.js';
import { explainCicd } from '../cicd/explain.controller.js';

export const repositoriesRouter = Router();
repositoriesRouter.use(requireAuth);

const scanLimiter = rateLimit({ windowMs: 60 * 1000, limit: 10 });
// Every question costs LLM tokens from a small free quota, so this limit is stricter
const askLimiter = rateLimit({ windowMs: 60 * 1000, limit: 5 });
// Each file view is one GitHub API call
const fileLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60 });
// Findings and CI/CD reads are plain database reads, but still worth limiting
const findingsLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60 });
// Each explanation is one LLM call and one GitHub call
const explainLimiter = rateLimit({ windowMs: 60 * 1000, limit: 10 });

repositoriesRouter.get('/', c.listRepositories);
repositoriesRouter.post('/connect', scanLimiter, c.connect);
repositoriesRouter.get('/connected', c.listConnected); // must be BEFORE '/:id'
repositoriesRouter.get('/:id', c.getOne);
repositoriesRouter.get('/:id/files', c.listFiles);
repositoriesRouter.get('/:id/file', fileLimiter, getFile);
repositoriesRouter.get('/:id/symbols', c.getSymbols);
repositoriesRouter.get('/:id/routes', c.listRoutes);
repositoriesRouter.post('/:id/rescan', scanLimiter, c.rescan);
repositoriesRouter.post('/:id/analyze', scanLimiter, c.analyze);
repositoriesRouter.post('/:id/index', scanLimiter, c.indexRepo);
repositoriesRouter.get('/:id/search', scanLimiter, c.search);
repositoriesRouter.post('/:id/ask', askLimiter, c.ask);
repositoriesRouter.get('/:id/review', findingsLimiter, getReview);
repositoriesRouter.post('/:id/review', scanLimiter, startReview);
repositoriesRouter.get('/:id/findings', findingsLimiter, listFindings);
repositoriesRouter.post('/:id/findings/explain', explainLimiter, explain);
repositoriesRouter.get('/:id/cicd', findingsLimiter, getCicd);
repositoriesRouter.post('/:id/cicd', scanLimiter, startCicd);
repositoriesRouter.post('/:id/cicd/explain', explainLimiter, explainCicd);