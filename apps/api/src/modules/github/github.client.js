import { AppError } from '../../common/errors.js';

const BASE = 'https://api.github.com';

export async function githubFetch(path, token) {
  const res = await fetch(`${BASE}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'RepoMind-AI',
    },
  });

  if (res.status === 401) {
    throw new AppError(401, 'GitHub token invalid or revoked. Please log in again.', 'GITHUB_TOKEN_INVALID');
  }
  if (res.status === 404) {
    // GitHub returns 404 for private repos you can't access, so we can't tell the difference
    throw new AppError(404, 'Repository not found or you do not have access', 'GITHUB_NOT_FOUND');
  }
  if (res.status === 409) {
    throw new AppError(409, 'Repository is empty', 'GITHUB_EMPTY_REPO');
  }
  if (res.status === 403 || res.status === 429) {
    throw new AppError(429, 'GitHub rate limit reached. Try again later.', 'GITHUB_RATE_LIMIT');
  }
  if (!res.ok) {
    throw new AppError(502, `GitHub API error (${res.status})`, 'GITHUB_ERROR');
  }
  return res.json();
}

// Downloads a file's content by its blob SHA
export async function fetchBlobText(fullName, sha, token) {
  const blob = await githubFetch(`/repos/${fullName}/git/blobs/${sha}`, token);
  return blob.encoding === 'base64'
    ? Buffer.from(blob.content, 'base64').toString('utf8')
    : String(blob.content);
}