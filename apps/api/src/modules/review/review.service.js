import { AppError } from '../../common/errors.js';
import { logger } from '../../common/logger.js';
import { Repository } from '../repositories/repository.model.js';
import { enqueueReview } from './review.queue.js';

// Same atomic-claim pattern as scans, analysis and indexing: two requests can't start two reviews
export async function requestReview(repositoryId) {
  const claimed = await Repository.findOneAndUpdate(
    { _id: repositoryId, reviewStatus: { $nin: ['pending', 'reviewing'] } },
    { $set: { reviewStatus: 'pending', reviewError: null } },
  );
  if (!claimed) return false;

  try {
    await enqueueReview(repositoryId);
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to enqueue review');
    await Repository.updateOne(
      { _id: repositoryId },
      { $set: { reviewStatus: 'failed', reviewError: 'Could not queue the review' } },
    );
    throw new AppError(503, 'Review queue unavailable, try again later', 'QUEUE_UNAVAILABLE');
  }
  return true;
}