import { Router } from 'express';
import { requireAuth } from '../../common/middleware/require-auth.js';
import * as c from './auth.controller.js';

export const authRouter = Router();
authRouter.get('/github/login', c.login);
authRouter.get('/github/callback', c.callback);
authRouter.get('/me', requireAuth, c.me);
authRouter.post('/logout', c.logout);