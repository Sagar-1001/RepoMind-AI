import { Queue } from 'bullmq';
import { createRedisConnection } from '../../config/redis.js';
import { ANALYSIS_QUEUE_NAME, ANALYSIS_JOB_ATTEMPTS } from './analysis.constants.js';

const analysisQueue = new Queue(ANALYSIS_QUEUE_NAME, { connection: createRedisConnection() });

// Only the repository id goes into Redis, never tokens or code
export function enqueueAnalysis(repositoryId) {
  return analysisQueue.add(
    'analyze',
    { repositoryId: String(repositoryId) },
    {
      jobId: `analyze-${repositoryId}`,
      attempts: ANALYSIS_JOB_ATTEMPTS,
      backoff: { type: 'exponential', delay: 10000 },
      removeOnComplete: true,
      removeOnFail: true,
    },
  );
}