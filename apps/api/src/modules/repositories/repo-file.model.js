import { Schema, model } from 'mongoose';

const repoFileSchema = new Schema({
  repositoryId: { type: Schema.Types.ObjectId, ref: 'Repository', required: true },
  path: { type: String, required: true },
  sha: String,
  size: Number,
  language: String,
  extension: String,
  scanId: String, // which scan run last saw this file (used to remove deleted files)
});

repoFileSchema.index({ repositoryId: 1, path: 1 }, { unique: true });
repoFileSchema.index({ repositoryId: 1, scanId: 1 });

export const RepoFile = model('RepoFile', repoFileSchema);