import { Schema, model } from 'mongoose';

// One report per repository. Results are small and always read together, so they are embedded.
const cicdReportSchema = new Schema(
  {
    repositoryId: { type: Schema.Types.ObjectId, ref: 'Repository', required: true, unique: true },
    checkerVersion: Number,
    inputsHash: String, // same inputs + same checker version = same report, so the work can be skipped
    score: { type: Number, default: null },
    grade: { type: String, default: null },
    raw: { type: Number, default: null },
    earned: Number,
    total: Number,
    cap: { type: Schema.Types.Mixed, default: null },
    counts: { type: Schema.Types.Mixed, default: {} },
    results: { type: Schema.Types.Mixed, default: [] },
    workflows: { type: Schema.Types.Mixed, default: [] },
    facts: { type: Schema.Types.Mixed, default: {} },
    starter: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true },
);
export const CicdReport = model('CicdReport', cicdReportSchema);
