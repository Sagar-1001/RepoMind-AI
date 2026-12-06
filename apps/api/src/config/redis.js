import IORedis from 'ioredis';
import { env } from './env.js';
import { logger } from '../common/logger.js';

// BullMQ Workers REQUIRE maxRetriesPerRequest: null (they use blocking commands).
// For the API side we want commands to fail fast if Redis is down,
// instead of hanging the HTTP request forever.
export function createRedisConnection({ forWorker = false } = {}) {
  const connection = new IORedis(env.REDIS_URL, {
    maxRetriesPerRequest: forWorker ? null : 2,
  });
  // Without this listener, a Redis error would crash the process
  connection.on('error', (err) => logger.error({ err: err.message }, 'Redis error'));
  return connection;
}