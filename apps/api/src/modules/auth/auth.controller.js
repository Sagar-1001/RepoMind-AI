import crypto from 'crypto';
import { env, isProd } from '../../config/env.js';
import { AppError } from '../../common/errors.js';
import { User } from './user.model.js';
import * as auth from './auth.service.js';

const cookieBase = {
  httpOnly: true,
  secure: isProd,
  sameSite: 'lax', // lax is required so the cookie survives the GitHub redirect
};

export const login = (_req, res) => {
  const state = crypto.randomBytes(16).toString('hex');
  res.cookie('oauth_state', state, { ...cookieBase, maxAge: 10 * 60 * 1000 });
  res.redirect(auth.buildAuthorizeUrl(state));
};

export const callback = async (req, res) => {
  const { code, state } = req.query;
  const saved = req.cookies?.oauth_state;

  // CSRF protection: state from GitHub must match the one we stored
  if (typeof code !== 'string' || typeof state !== 'string' || typeof saved !== 'string') {
    throw new AppError(400, 'Invalid OAuth callback', 'OAUTH_FAILED');
  }
  const a = Buffer.from(state);
  const b = Buffer.from(saved);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AppError(400, 'OAuth state mismatch', 'OAUTH_STATE_MISMATCH');
  }
  res.clearCookie('oauth_state');

  const accessToken = await auth.exchangeCodeForToken(code);
  const user = await auth.loginWithGithubToken(accessToken);

  res.cookie('session', auth.signSession(user.id), {
    ...cookieBase,
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
  res.redirect(env.CLIENT_URL);
};

export const me = async (req, res) => {
  const user = await User.findById(req.userId);
  if (!user) throw new AppError(401, 'User not found', 'UNAUTHENTICATED');
  res.json({
    id: user.id,
    login: user.login,
    name: user.name,
    avatarUrl: user.avatarUrl,
  });
};

export const logout = (_req, res) => {
  res.clearCookie('session', cookieBase);
  res.status(204).end();
};