import { Schema, model } from 'mongoose';

const findingSchema = new Schema(
  {
    ruleId: { type: String, required: true },
    severity: { type: String, enum: ['error', 'warning'], required: true },
    category: { type: String, enum: ['bug', 'quality', 'security'], required: true },
    line: Number,
    column: Number,
    endLine: Number,
    endColumn: Number,
    message: String,
  },
  { _id: false },
);

// One document per reviewed file. A file with zero findings still gets a document,
// which is how we know it was reviewed and can skip it next time if its sha is unchanged.
const fileReviewSchema = new Schema(
  {
    repositoryId: { type: Schema.Types.ObjectId, ref: 'Repository', required: true },
    path: { type: String, required: true },
    sha: { type: String, required: true },
    language: String,
    reviewerVersion: { type: Number, required: true },
    total: { type: Number, default: 0 },
    counts: {
      errors: { type: Number, default: 0 },
      warnings: { type: Number, default: 0 },
      bug: { type: Number, default: 0 },
      quality: { type: Number, default: 0 },
      security: { type: Number, default: 0 },
    },
    findings: { type: [findingSchema], default: [] },
  },
  { timestamps: true },
);

fileReviewSchema.index({ repositoryId: 1, path: 1 }, { unique: true });

export const FileReview = model('FileReview', fileReviewSchema);