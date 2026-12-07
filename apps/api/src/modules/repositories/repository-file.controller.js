import { AppError } from '../../common/errors.js';
import { getGithubTokenForUser } from '../auth/auth.service.js';
import { fetchBlobText } from '../github/github.client.js';
import { RepoFile } from './repo-file.model.js';
import * as service from './repositories.service.js';

// Returns one file's text so the frontend can show cited code in the editor.
export const getFile = async (req, res) => {
  const repo = await service.getOwnedRepository(req.userId, req.params.id); // ownership first

  const path = req.query.path;
  if (typeof path !== 'string' || path.length === 0 || path.length > 500) {
    throw new AppError(400, 'Query parameter "path" is required', 'VALIDATION_ERROR');
  }

  // Only files from this repository's scanned file list can be requested.
  // The path is never put into a GitHub URL; we use the stored blob SHA instead.
  const file = await RepoFile.findOne({ repositoryId: repo._id, path }).lean();
  if (!file) throw new AppError(404, 'File not found in this repository', 'NOT_FOUND');

  const token = await getGithubTokenForUser(req.userId);
  const content = await fetchBlobText(repo.fullName, file.sha, token);

  res.json({ path: file.path, language: file.language, sha: file.sha, size: file.size, content });
};