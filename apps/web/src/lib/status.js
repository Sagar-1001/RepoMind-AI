const ACTIVE = new Set(['pending', 'scanning', 'analyzing', 'indexing']);

export const isBusy = (r) => [r.scanStatus, r.analysisStatus, r.indexStatus].some((s) => ACTIVE.has(s));

// One human-friendly state for the whole scan -> analyze -> index pipeline
export function pipeline(r) {
  if (ACTIVE.has(r.scanStatus)) return { state: 'busy', label: 'Scanning files…' };
  if (ACTIVE.has(r.analysisStatus)) return { state: 'busy', label: 'Analyzing code…' };
  if (ACTIVE.has(r.indexStatus)) return { state: 'busy', label: 'Indexing for search…' };
  if (r.scanStatus === 'failed') return { state: 'failed', label: 'Scan failed', detail: r.scanError };
  if (r.analysisStatus === 'failed') return { state: 'failed', label: 'Analysis failed', detail: r.analysisError };
  if (r.indexStatus === 'failed') return { state: 'failed', label: 'Indexing failed', detail: r.indexError };
  if (r.indexStatus === 'completed' && r.indexedAt) return { state: 'ready', label: 'Ready to chat' };
  return { state: 'waiting', label: 'Not indexed yet' };
}