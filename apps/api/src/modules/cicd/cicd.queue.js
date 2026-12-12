import { Queue } from 'bullmq';
import { createRedisConnection } from '../../config/redis.js';
import { CICD_QUEUE_NAME, CICD_JOB_ATTEMPTS } from './cicd.constants.js';
const cicdQueue = new Queue(CICD_QUEUE_NAME, { connection: createRedisConnection() });

// Only the repository id goes into Redis, never tokens or code
export function enqueueCicd(repositoryId) {
  return cicdQueue.add(
    'cicd',
    { repositoryId: String(repositoryId) },
    {
      jobId: `cicd-${repositoryId}`,
      attempts: CICD_JOB_ATTEMPTS,
      backoff: { type: 'exponential', delay: 10000 },
      removeOnComplete: true,
      removeOnFail: true,
    },
  );
}
