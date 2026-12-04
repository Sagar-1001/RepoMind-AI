import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../common/logger.js';

export async function connectDb() {
  await mongoose.connect(env.MONGO_URI);
  logger.info('MongoDB connected');
}

export async function disconnectDb() {
  await mongoose.disconnect();
}