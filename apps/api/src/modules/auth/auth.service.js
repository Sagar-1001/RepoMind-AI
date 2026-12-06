import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { AppError } from '../../common/errors.js';
import { encrypt, decrypt } from '../../common/crypto.js';
import { githubFetch } from '../github/github.client.js';
import { User } from './user.model.js';

export const callbackUrl = `${env.API_URL}/api/auth/github/callback`;

export function buildAuthorizeUrl(state) {
  const params = new URLSearchParams({
    client_id: env.GITHUB_CLIENT_ID,
    redirect_uri: callbackUrl,
    // 'repo' is needed for private repos and later for branches/PRs.
    scope: 'read:user user:email repo',
    state,
  });
  return `https://github.com/login/oauth/authorize?${params}`;
}

export async function exchangeCodeForToken(code) {
  const res = await fetch('https://github.com/login/oauth/access_token', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: env.GITHUB_CLIENT_ID,
      client_secret: env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: callbackUrl,
    }),
  });
  const data = await res.json();
  if (!data.access_token) {
    throw new AppError(400, 'GitHub code exchange failed', 'OAUTH_FAILED');
  }
  return data.access_token;
}

export async function loginWithGithubToken(accessToken) {
  const gh = await githubFetch('/user', accessToken);
  return User.findOneAndUpdate(
    { githubId: gh.id },
    {
      login: gh.login,
      name: gh.name,
      email: gh.email,
      avatarUrl: gh.avatar_url,
      encryptedAccessToken: encrypt(accessToken),
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
}

export function signSession(userId) {
  return jwt.sign({ sub: userId }, env.JWT_SECRET, { expiresIn: '7d' });
}

// One place to get a user's GitHub token. Used by the API and by the worker.
export async function getGithubTokenForUser(userId) {
  const user = await User.findById(userId).select('+encryptedAccessToken');
  if (!user) throw new AppError(401, 'User not found', 'UNAUTHENTICATED');
  return decrypt(user.encryptedAccessToken);
}