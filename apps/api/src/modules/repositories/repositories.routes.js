import { Router } from 'express';
import { requireAuth } from '../../common/middleware/require-auth.js';
import { listRepositories } from './repositories.controller.js';

export const repositoriesRouter = Router();
repositoriesRouter.use(requireAuth);
repositoriesRouter.get('/', listRepositories);