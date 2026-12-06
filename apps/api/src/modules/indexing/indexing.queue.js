import { Queue } from 'bullmq';
import { createRedisConnection } from '../../config/redis.js';
import { INDEX_QUEUE_NAME, INDEX_JOB_ATTEMPTS } from './indexing.constants.js';

const indexQueue = new Queue(INDEX_QUEUE_NAME, { connection: createRedisConnection() });

// Only the repository id goes into Redis
export function enqueueIndexing(repositoryId) {
  return indexQueue.add(
    'index',
    { repositoryId: String(repositoryId) },
    {
      jobId: `index-${repositoryId}`,
      attempts: INDEX_JOB_ATTEMPTS,
      backoff: { type: 'exponential', delay: 10000 },
      removeOnComplete: true,
      removeOnFail: true,
    },
  );
}