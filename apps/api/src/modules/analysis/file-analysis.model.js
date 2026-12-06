import { Schema, model } from 'mongoose';

const sub = (def) => new Schema(def, { _id: false });

const importSchema = sub({
  source: String,
  kind: String, // import | require | dynamic | reexport
  specifiers: [String],
  line: Number,
  type: String, // relative | external | builtin | alias   (filled after resolution)
  package: String,
  resolvedPath: String, // the repo file this import points to, or null
});

const exportSchema = sub({ name: String, kind: String, line: Number });

const functionSchema = sub({
  name: String,
  kind: String, // function | arrow | method | constructor
  className: String,
  startLine: Number,
  endLine: Number,
  exported: Boolean,
  isAsync: Boolean,
  isStatic: Boolean,
  params: String,
});

const classSchema = sub({
  name: String,
  superClass: String,
  startLine: Number,
  endLine: Number,
  exported: Boolean,
  methods: [String],
});

const routeSchema = sub({
  method: String,
  path: String,
  handler: String,
  receiver: String,
  line: Number,
  confidence: String, // high | low
});

const fileAnalysisSchema = new Schema(
  {
    repositoryId: { type: Schema.Types.ObjectId, ref: 'Repository', required: true },
    path: { type: String, required: true },
    sha: String, // which file version this analysis belongs to (cache key)
    analyzerVersion: Number,
    language: String,
    lineCount: Number,
    hasSyntaxErrors: { type: Boolean, default: false },
    depthLimited: { type: Boolean, default: false },
    parseError: { type: String, default: null },
    imports: [importSchema],
    exports: [exportSchema],
    functions: [functionSchema],
    classes: [classSchema],
    routes: [routeSchema],
  },
  { timestamps: true },
);

fileAnalysisSchema.index({ repositoryId: 1, path: 1 }, { unique: true });

export const FileAnalysis = model('FileAnalysis', fileAnalysisSchema);