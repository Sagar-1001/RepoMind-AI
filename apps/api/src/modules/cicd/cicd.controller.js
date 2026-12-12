import { AppError } from '../../common/errors.js';
import { Repository } from '../repositories/repository.model.js';
import * as repoService from '../repositories/repositories.service.js';
import { CicdReport } from './cicd-report.model.js';
import { requestCicd } from './cicd.service.js';
const statusPayload = (repo) => ({
  status: repo.cicdStatus,
  error: repo.cicdError,
  checkedAt: repo.cicdAt,
  stats: repo.cicdStats,
});
export const getCicd = async (req, res) => {
  const repo = await repoService.getOwnedRepository(req.userId, req.params.id); // ownership first
  const report = await CicdReport.findOne({ repositoryId: repo._id })
    .select('-_id -__v -repositoryId -inputsHash')
    .lean();
  res.json({ ...statusPayload(repo), report: report ?? null });
};
export const startCicd = async (req, res) => {
  const repo = await repoService.getOwnedRepository(req.userId, req.params.id);
  if (repo.scanStatus !== 'completed') {
    throw new AppError(409, 'Scan must complete before a CI/CD check', 'SCAN_NOT_COMPLETE');
  }
  const started = await requestCicd(repo._id);
  if (!started) throw new AppError(409, 'A CI/CD check is already in progress', 'CICD_IN_PROGRESS');
  res.status(202).json(statusPayload(await Repository.findById(repo._id)));
};
