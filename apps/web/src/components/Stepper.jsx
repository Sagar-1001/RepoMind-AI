import { steps } from '../lib/status.js';
import Icon from './Icon.jsx';

const TONE = {
  done: 'text-emerald-300',
  busy: 'text-sky-300',
  failed: 'text-red-300',
  idle: 'text-zinc-500',
};

function Dot({ status }) {
  if (status === 'done') return <Icon name="check" className="h-3.5 w-3.5" />;
  if (status === 'failed') return <Icon name="x" className="h-3.5 w-3.5" />;
  if (status === 'busy') {
    return <span className="h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" />;
  }
  return <span className="h-2.5 w-2.5 rounded-full border border-current" />;
}

// Shows where a repository is in scan -> analyze -> index -> review
export default function Stepper({ repo }) {
  const items = steps(repo);
  return (
    <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
      {items.map((s, i) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className={`flex items-center gap-1.5 text-xs font-medium ${TONE[s.status]}`}>
            <Dot status={s.status} />
            {s.label}
          </span>
          {i < items.length - 1 && <span className="h-px w-4 bg-white/10" />}
        </li>
      ))}
    </ol>
  );
}