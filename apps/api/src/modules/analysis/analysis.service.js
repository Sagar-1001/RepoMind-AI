import { AppError } from '../../common/errors.js';
import { logger } from '../../common/logger.js';
import { Repository } from '../repositories/repository.model.js';
import { enqueueAnalysis } from './analysis.queue.js';

// Same atomic-claim pattern as requestScan: two requests can't start two analyses
export async function requestAnalysis(repositoryId) {
  const claimed = await Repository.findOneAndUpdate(
    { _id: repositoryId, analysisStatus: { $nin: ['pending', 'analyzing'] } },
    { $set: { analysisStatus: 'pending', analysisError: null } },
  );
  if (!claimed) return false;

  try {
    await enqueueAnalysis(repositoryId);
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to enqueue analysis');
    await Repository.updateOne(
      { _id: repositoryId },
      { $set: { analysisStatus: 'failed', analysisError: 'Could not queue the analysis' } },
    );
    throw new AppError(503, 'Analysis queue unavailable, try again later', 'QUEUE_UNAVAILABLE');
  }
  return true;
}