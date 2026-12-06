import { Schema, model } from 'mongoose';

const indexedFileSchema = new Schema(
  {
    repositoryId: { type: Schema.Types.ObjectId, ref: 'Repository', required: true },
    path: { type: String, required: true },
    sha: String,
    indexerVersion: Number,
    embeddingModel: String,
    chunkCount: { type: Number, default: 0 },
  },
  { timestamps: true },
);

indexedFileSchema.index({ repositoryId: 1, path: 1 }, { unique: true });

export const IndexedFile = model('IndexedFile', indexedFileSchema);