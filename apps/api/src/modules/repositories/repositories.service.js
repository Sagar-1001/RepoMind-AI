import mongoose from 'mongoose';
import { AppError } from '../../common/errors.js';
import { logger } from '../../common/logger.js';
import { githubFetch } from '../github/github.client.js';
import { getGithubTokenForUser } from '../auth/auth.service.js';
import { enqueueScan } from '../scanning/scan.queue.js';
import { Repository } from './repository.model.js';

// Ownership rule: a repo is only reachable through its owner's userId.
// Returning 404 (not 403) avoids revealing whether someone else's repo exists.
export async function getOwnedRepository(userId, id) {
  if (!mongoose.isValidObjectId(id)) throw new AppError(404, 'Repository not found', 'NOT_FOUND');
  const repo = await Repository.findOne({ _id: id, userId });
  if (!repo) throw new AppError(404, 'Repository not found', 'NOT_FOUND');
  return repo;
}

// Atomically claim the scan so two clicks can't queue two scans.
// Returns false if a scan is already pending or running.
export async function requestScan(repositoryId) {
  const claimed = await Repository.findOneAndUpdate(
    { _id: repositoryId, scanStatus: { $nin: ['pending', 'scanning'] } },
    { $set: { scanStatus: 'pending', scanError: null } },
  );
  if (!claimed) return false;

  try {
    await enqueueScan(repositoryId);
  } catch (err) {
    logger.error({ err: err.message }, 'Failed to enqueue scan');
    await Repository.updateOne(
      { _id: repositoryId },
      { $set: { scanStatus: 'failed', scanError: 'Could not queue the scan' } },
    );
    throw new AppError(503, 'Scan queue unavailable, try again later', 'QUEUE_UNAVAILABLE');
  }
  return true;
}

export async function connectRepository(userId, fullName) {
  const token = await getGithubTokenForUser(userId);

  // Authorization check: GitHub only returns this repo if the user's own token can access it
  const gh = await githubFetch(`/repos/${fullName}`, token);

  const repo = await Repository.findOneAndUpdate(
    { userId, githubId: gh.id },
    {
      $set: {
        fullName: gh.full_name,
        owner: gh.owner.login,
        name: gh.name,
        private: gh.private,
        defaultBranch: gh.default_branch,
        language: gh.language,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );

  await requestScan(repo._id);
  return Repository.findById(repo._id);
}