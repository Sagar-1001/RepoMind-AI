export const REVIEW_QUEUE_NAME = 'repo-review';
export const REVIEW_JOB_ATTEMPTS = 3;

// Bump this whenever the rule set in lint-config.js changes, so old results get recomputed
export const REVIEWER_VERSION = 1;

// Only JavaScript is reviewed. Other languages are skipped, not failed.
export const REVIEWABLE_EXTENSIONS = ['js', 'jsx', 'mjs', 'cjs'];

// Very large files are usually bundles or generated code, and linting them is slow and noisy
export const MAX_REVIEW_FILE_BYTES = 250_000;

// Keeps one terrible file from filling the database
export const MAX_FINDINGS_PER_FILE = 200;