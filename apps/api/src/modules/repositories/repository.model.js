import { Schema, model } from 'mongoose';

const repositorySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    githubId: { type: Number, required: true },
    fullName: { type: String, required: true },
    owner: String,
    name: String,
    private: Boolean,
    defaultBranch: String,
    language: String,

    scanStatus: {
      type: String,
      enum: ['idle', 'pending', 'scanning', 'completed', 'failed'],
      default: 'idle',
    },
    scanError: { type: String, default: null },
    lastScannedAt: Date,
    fileCount: { type: Number, default: 0 },
    skippedCount: { type: Number, default: 0 },
    skipSummary: { type: Schema.Types.Mixed, default: {} },
    truncated: { type: Boolean, default: false },

    analysisStatus: {
      type: String,
      enum: ['idle', 'pending', 'analyzing', 'completed', 'failed'],
      default: 'idle',
    },
    analysisError: { type: String, default: null },
    analyzedAt: Date,
    analysisStats: { type: Schema.Types.Mixed, default: {} },

    indexStatus: {
      type: String,
      enum: ['idle', 'pending', 'indexing', 'completed', 'failed'],
      default: 'idle',
    },
    indexError: { type: String, default: null },
    indexedAt: Date,
    indexStats: { type: Schema.Types.Mixed, default: {} },

    reviewStatus: {
      type: String,
      enum: ['idle', 'pending', 'reviewing', 'completed', 'failed'],
      default: 'idle',
    },
    reviewError: { type: String, default: null },
    reviewedAt: Date,
    reviewStats: { type: Schema.Types.Mixed, default: {} },

    cicdStatus: {
      type: String,
      enum: ['idle', 'pending', 'checking', 'completed', 'failed'],
      default: 'idle',
    },
    cicdError: { type: String, default: null },
    cicdAt: Date,
    cicdStats: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

// The same GitHub repo can be connected by different users, but only once per user
repositorySchema.index({ userId: 1, githubId: 1 }, { unique: true });

export const Repository = model('Repository', repositorySchema);