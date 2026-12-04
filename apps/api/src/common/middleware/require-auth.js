import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { AppError } from '../errors.js';

export const requireAuth = (req, _res, next) => {
  const token = req.cookies?.session;
  if (!token) throw new AppError(401, 'Not authenticated', 'UNAUTHENTICATED');
  try {
    const payload = jwt.verify(token, env.JWT_SECRET);
    req.userId = payload.sub;
    next();
  } catch {
    throw new AppError(401, 'Invalid or expired session', 'UNAUTHENTICATED');
  }
};