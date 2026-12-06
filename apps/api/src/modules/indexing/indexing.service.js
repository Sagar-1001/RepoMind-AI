import { AppError } from '../../common/errors.js';
import { logger } from '../../common/logger.js';
import { Repository } from '../repositories/repository.model.js';
import { enqueueIndexing } from './indexing.queue.js';
import { embedQuery } from './embedder.js';
import { searchChunks } from './vector-store.js';

// Same atomic-claim pattern as scans and analysis
export async function requestIndexing(repositoryId) {
  const claimed = await Repository.findOneAndUpdate(
    { _id: repositoryId, indexStatus: { $nin: ['pending', 'indexing'] } },
    { $set: { indexStatus: 'pending', indexError: null } },
  );
  if (!claimed) return false;

  try {
    await enqueueIndexing(repositoryId);
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to enqueue indexing');
    await Repository.updateOne(
      { _id: repositoryId },
      { $set: { indexStatus: 'failed', indexError: 'Could not queue the indexing' } },
    );
    throw new AppError(503, 'Indexing queue unavailable, try again later', 'QUEUE_UNAVAILABLE');
  }
  return true;
}

// `repo` must already be ownership-checked by the caller (getOwnedRepository)
export async function searchRepository(repo, question, limit) {
  const vector = await embedQuery(question);
  return searchChunks(repo._id, vector, limit);
}