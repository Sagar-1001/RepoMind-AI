import { pipeline } from '../lib/status.js';

const STYLES = {
  ready: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/20',
  busy: 'bg-sky-400/10 text-sky-300 ring-sky-400/20',
  failed: 'bg-red-400/10 text-red-300 ring-red-400/20',
  waiting: 'bg-zinc-400/10 text-zinc-300 ring-zinc-400/20',
};

export default function StatusBadge({ repo }) {
  const p = pipeline(repo);
  return (
    <span
      title={p.detail ?? ''}
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${STYLES[p.state]}`}
    >
      {p.state === 'busy' ? (
        <span className="h-2 w-2 animate-pulse rounded-full bg-current" />
      ) : (
        <span className="h-1.5 w-1.5 rounded-full bg-current" />
      )}
      {p.label}
    </span>
  );
}