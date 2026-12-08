import { Queue } from 'bullmq';
import { createRedisConnection } from '../../config/redis.js';
import { REVIEW_QUEUE_NAME, REVIEW_JOB_ATTEMPTS } from './review.constants.js';

const reviewQueue = new Queue(REVIEW_QUEUE_NAME, { connection: createRedisConnection() });

// Only the repository id goes into Redis, never tokens or code
export function enqueueReview(repositoryId) {
  return reviewQueue.add(
    'review',
    { repositoryId: String(repositoryId) },
    {
      jobId: `review-${repositoryId}`,
      attempts: REVIEW_JOB_ATTEMPTS,
      backoff: { type: 'exponential', delay: 10000 },
      removeOnComplete: true,
      removeOnFail: true,
    },
  );
}