import { AppError } from '../../common/errors.js';
import { decrypt } from '../../common/crypto.js';
import { User } from '../auth/user.model.js';
import { githubFetch } from '../github/github.client.js';

export const listRepositories = async (req, res) => {
  // Explicitly select the hidden token field
  const user = await User.findById(req.userId).select('+encryptedAccessToken');
  if (!user) throw new AppError(401, 'User not found', 'UNAUTHENTICATED');

  const token = decrypt(user.encryptedAccessToken);
  // The token belongs to this user, so GitHub only returns repos they can access.
  const repos = await githubFetch(
    '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member',
    token,
  );

  // Return only the fields the frontend needs
  res.json(
    repos.map((r) => ({
      githubId: r.id,
      fullName: r.full_name,
      private: r.private,
      description: r.description,
      language: r.language,
      defaultBranch: r.default_branch,
      updatedAt: r.updated_at,
      archived: r.archived,
    })),
  );
};