import { pipeline } from '../lib/status.js';

const STYLES = {
  ready: 'bg-emerald-500/15 text-emerald-300',
  busy: 'bg-sky-500/15 text-sky-300',
  failed: 'bg-red-500/15 text-red-300',
  waiting: 'bg-slate-500/20 text-slate-300',
};

export default function StatusBadge({ repo }) {
  const p = pipeline(repo);
  return (
    <span
      title={p.detail ?? ''}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${STYLES[p.state]}`}
    >
      {p.state === 'busy' && <span className="h-2 w-2 animate-pulse rounded-full bg-current" />}
      {p.label}
    </span>
  );
}