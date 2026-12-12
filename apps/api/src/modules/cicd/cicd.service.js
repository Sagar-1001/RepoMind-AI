import { AppError } from '../../common/errors.js';
import { logger } from '../../common/logger.js';
import { Repository } from '../repositories/repository.model.js';
import { enqueueCicd } from './cicd.queue.js';

// Same atomic-claim pattern as scans, analysis, indexing and review
export async function requestCicd(repositoryId) {
  const claimed = await Repository.findOneAndUpdate(
    { _id: repositoryId, cicdStatus: { $nin: ['pending', 'checking'] } },
    { $set: { cicdStatus: 'pending', cicdError: null } },
  );
  if (!claimed) return false;
  try {
    await enqueueCicd(repositoryId);
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to enqueue CI/CD check');
    await Repository.updateOne(
      { _id: repositoryId },
      { $set: { cicdStatus: 'failed', cicdError: 'Could not queue the CI/CD check' } },
    );
    throw new AppError(503, 'CI/CD check queue unavailable, try again later', 'QUEUE_UNAVAILABLE');
  }
  return true;
}
