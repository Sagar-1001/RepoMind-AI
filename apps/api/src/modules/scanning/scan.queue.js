import { Queue } from 'bullmq';
import { createRedisConnection } from '../../config/redis.js';
import { SCAN_QUEUE_NAME, SCAN_JOB_ATTEMPTS } from './scan.constants.js';

const scanQueue = new Queue(SCAN_QUEUE_NAME, { connection: createRedisConnection() });

// The job holds ONLY the repository id. Never put tokens in a queue:
// Redis is not encrypted at rest, and anyone who can read it could read the token.
export function enqueueScan(repositoryId) {
  return scanQueue.add(
    'scan',
    { repositoryId: String(repositoryId) },
    {
      jobId: `scan-${repositoryId}`, // one scan job per repo at a time
      attempts: SCAN_JOB_ATTEMPTS,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: true,
      removeOnFail: true, // the failure reason is stored on the Repository document
    },
  );
}