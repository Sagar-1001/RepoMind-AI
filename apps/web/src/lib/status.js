const ACTIVE = new Set(['pending', 'scanning', 'analyzing', 'indexing', 'reviewing']);
const isActive = (s) => ACTIVE.has(s);

export const isBusy = (r) =>
  [r.scanStatus, r.analysisStatus, r.indexStatus, r.reviewStatus].some(isActive);

// One human-friendly state for the whole scan -> analyze -> index (+ review) pipeline
export function pipeline(r) {
  if (isActive(r.scanStatus)) return { state: 'busy', label: 'Scanning files…' };
  if (isActive(r.analysisStatus)) return { state: 'busy', label: 'Analyzing code…' };
  if (isActive(r.indexStatus)) return { state: 'busy', label: 'Indexing for search…' };
  if (isActive(r.reviewStatus)) return { state: 'busy', label: 'Reviewing code…' };
  if (r.scanStatus === 'failed') return { state: 'failed', label: 'Scan failed', detail: r.scanError };
  if (r.analysisStatus === 'failed') return { state: 'failed', label: 'Analysis failed', detail: r.analysisError };
  if (r.indexStatus === 'failed') return { state: 'failed', label: 'Indexing failed', detail: r.indexError };
  if (r.indexStatus === 'completed' && r.indexedAt) return { state: 'ready', label: 'Ready to chat' };
  return { state: 'waiting', label: 'Not indexed yet' };
}

const stepState = (s) => (s === 'completed' ? 'done' : s === 'failed' ? 'failed' : isActive(s) ? 'busy' : 'idle');

// The four pipeline stages, for the stepper
export const steps = (r) => [
  { key: 'scan', label: 'Scan', status: stepState(r.scanStatus) },
  { key: 'analysis', label: 'Analyze', status: stepState(r.analysisStatus) },
  { key: 'index', label: 'Index', status: stepState(r.indexStatus) },
  { key: 'review', label: 'Review', status: stepState(r.reviewStatus) },
];