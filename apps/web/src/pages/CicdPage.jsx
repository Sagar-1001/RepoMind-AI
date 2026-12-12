import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import CodeViewer from '../components/CodeViewer.jsx';
import CicdExplanation from '../components/CicdExplanation.jsx';
import Icon from '../components/Icon.jsx';

const STATUS = {
  failed: { label: 'Failed', dot: 'bg-red-400', pill: 'bg-red-400/10 text-red-300 ring-red-400/20', order: 0 },
  warning: { label: 'Warning', dot: 'bg-amber-300', pill: 'bg-amber-300/10 text-amber-200 ring-amber-300/20', order: 1 },
  passed: { label: 'Passed', dot: 'bg-emerald-400', pill: 'bg-emerald-400/10 text-emerald-300 ring-emerald-400/20', order: 2 },
  not_verified: { label: 'Not verified', dot: 'bg-zinc-500', pill: 'bg-zinc-400/10 text-zinc-300 ring-zinc-400/20', order: 3 },
  not_applicable: { label: 'N/A', dot: 'bg-zinc-600', pill: 'bg-zinc-400/10 text-zinc-400 ring-zinc-400/10', order: 4 },
};

const SEVERITY = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };

const GRADE_TONE = {
  A: { stroke: 'stroke-emerald-400', text: 'text-emerald-300' },
  B: { stroke: 'stroke-emerald-400', text: 'text-emerald-300' },
  C: { stroke: 'stroke-amber-300', text: 'text-amber-200' },
  D: { stroke: 'stroke-orange-400', text: 'text-orange-300' },
  F: { stroke: 'stroke-red-400', text: 'text-red-300' },
};

function Chip({ active, onClick, count, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition ${
        active ? 'bg-amber-300 text-zinc-950 ring-amber-300' : 'text-zinc-300 ring-white/10 hover:bg-white/5'
      }`}
    >
      {children}
      {count !== undefined && <span className={active ? 'text-zinc-700' : 'text-zinc-500'}>{count}</span>}
    </button>
  );
}

function ScoreRing({ score, grade }) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const tone = GRADE_TONE[grade] ?? GRADE_TONE.F;
  const pct = score ?? 0;
  return (
    <div className="relative h-32 w-32 shrink-0">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={radius} fill="none" strokeWidth="9" className="stroke-white/[0.07]" />
        <circle
          cx="60"
          cy="60"
          r={radius}
          fill="none"
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - pct / 100)}
          className={`${tone.stroke} transition-all duration-700`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-bold tabular-nums">{score ?? '–'}</span>
        <span className={`text-xs font-semibold ${grade ? tone.text : 'text-zinc-500'}`}>{grade ? `Grade ${grade}` : 'Not scored'}</span>
      </div>
    </div>
  );
}

function CodeBlock({ label, text, copied, onCopy }) {
  return (
    <div className="mt-3 overflow-hidden rounded-lg border border-white/[0.07] bg-black/40">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-1.5 text-[11px] text-zinc-500">
        <span>{label}</span>
        <button type="button" onClick={onCopy} className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-100">
          <Icon name={copied ? 'check' : 'copy'} className="h-3 w-3" /> {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-zinc-200">{text}</pre>
    </div>
  );
}

export default function CicdPage() {
  const { repo, setCicd } = useOutletContext();
  const { describeError } = useAuth();

  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [filter, setFilter] = useState('all');
  const [open, setOpen] = useState(null); // id of the expanded rule
  const [selection, setSelection] = useState(null);
  const [copied, setCopied] = useState('');
  const [showFormula, setShowFormula] = useState(false);
  const explanations = useRef(new Map()); // AI answers already fetched on this page

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/repositories/${repo.id}/cicd`);
      setData(d);
      setError('');
      setCicd?.({ status: d.status, score: d.report?.score ?? null, grade: d.report?.grade ?? null });
    } catch (err) {
      setError(describeError(err));
    }
  }, [repo.id, describeError, setCicd]);

  useEffect(() => {
    load();
  }, [load]);

  // Poll only while the check is running
  const busy = data ? ['pending', 'checking'].includes(data.status) : false;
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setInterval(load, 2500);
    return () => clearInterval(timer);
  }, [busy, load]);

  async function start() {
    setStarting(true);
    setError('');
    try {
      await api(`/api/repositories/${repo.id}/cicd`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setStarting(false);
    }
  }

  async function copy(text, key) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(''), 1500);
    } catch {
      // clipboard access can be blocked by the browser
    }
  }

  const report = data?.report ?? null;
  const results = useMemo(
    () => [...(report?.results ?? [])].sort((a, b) => STATUS[a.status].order - STATUS[b.status].order || b.weight - a.weight),
    [report],
  );
  const counts = report?.counts ?? {};
  const visible = results.filter((r) => {
    if (filter === 'all') return true;
    if (filter === 'skipped') return r.status === 'not_verified' || r.status === 'not_applicable';
    return r.status === filter;
  });
  const titleOf = (id) => results.find((r) => r.id === id)?.title ?? id;
  const activeRule = results.find((r) => r.id === open) ?? null;

  function pick(rule, evidence) {
    setSelection({
      path: evidence.path,
      startLine: evidence.line,
      endLine: evidence.line,
      tone: rule.status === 'failed' ? 'error' : rule.status === 'warning' ? 'warning' : 'cite',
    });
  }

  const showStarter = !selection && report?.starter;

  return (
    <div className="grid h-full min-h-0 lg:grid-cols-[minmax(380px,500px)_minmax(0,1fr)]">
      <section className="flex h-[75vh] min-h-0 flex-col border-b border-white/[0.06] lg:h-auto lg:border-b-0 lg:border-r">
        <div className="space-y-4 border-b border-white/[0.06] p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold tracking-tight">CI/CD readiness</h2>
              <p
                className="mt-1 inline-flex items-center gap-1.5 rounded-full bg-emerald-400/10 px-2 py-0.5 text-[11px] font-medium text-emerald-300 ring-1 ring-inset ring-emerald-400/20"
                title="Fixed rules and a fixed formula. The same repository always gets the same score. No AI is involved."
              >
                <Icon name="check" className="h-3 w-3" /> Deterministic · rules, not AI
              </p>
            </div>
            <button type="button" onClick={start} disabled={starting || busy} className="btn btn-ghost">
              <Icon name="refresh" className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
              {busy ? 'Checking…' : report ? 'Re-run' : 'Run check'}
            </button>
          </div>

          {report && (
            <>
              <div className="flex items-center gap-5">
                <ScoreRing score={report.score} grade={report.grade} />
                <div className="min-w-0 space-y-1.5 text-sm">
                  <p className="text-zinc-300">
                    <span className="font-semibold text-red-300">{counts.failed ?? 0}</span> failed ·{' '}
                    <span className="font-semibold text-amber-200">{counts.warning ?? 0}</span> warnings ·{' '}
                    <span className="font-semibold text-emerald-300">{counts.passed ?? 0}</span> passed
                  </p>
                  <p className="text-xs text-zinc-500">
                    {report.workflows.length} workflow file{report.workflows.length === 1 ? '' : 's'}
                    {report.facts?.ecosystems?.length ? ` · ${report.facts.ecosystems.join(', ')}` : ''}
                    {report.facts?.testFiles ? ` · ${report.facts.testFiles} test files` : ''}
                  </p>
                  {data.checkedAt && <p className="text-[11px] text-zinc-600">Checked {new Date(data.checkedAt).toLocaleString()}</p>}
                  <button type="button" onClick={() => setShowFormula((v) => !v)} className="text-xs text-amber-300 hover:underline">
                    {showFormula ? 'Hide' : 'How is this scored?'}
                  </button>
                </div>
              </div>

              {report.cap && report.raw > report.cap.limit && (
                <p className="rounded-lg border border-red-400/20 bg-red-400/10 p-3 text-xs text-red-200">
                  Score capped at {report.cap.limit} (it would be {report.raw}) because of a failed {report.cap.severity} rule:{' '}
                  {report.cap.ruleIds.map(titleOf).join(', ')}.
                </p>
              )}

              {showFormula && (
                <div className="rounded-lg border border-white/[0.07] bg-zinc-900/60 p-3 text-xs leading-relaxed text-zinc-400">
                  <p>
                    Score = points earned ÷ points available × 100. Each rule has a weight. <b className="text-zinc-200">Passed</b> earns the full
                    weight, <b className="text-zinc-200">Warning</b> earns half, <b className="text-zinc-200">Failed</b> earns nothing. Rules that are
                    N/A or not verified are left out, so they never help or hurt. A failed critical rule caps the score at 40, and a failed high
                    rule caps it at 75. No AI is involved.
                  </p>
                  <p className="mt-2 font-mono text-zinc-300">
                    {report.earned} / {report.total} points → {report.raw}
                  </p>
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                <Chip active={filter === 'all'} onClick={() => setFilter('all')}>
                  All
                </Chip>
                <Chip active={filter === 'failed'} onClick={() => setFilter(filter === 'failed' ? 'all' : 'failed')} count={counts.failed ?? 0}>
                  <span className="h-1.5 w-1.5 rounded-full bg-red-400" /> Failed
                </Chip>
                <Chip active={filter === 'warning'} onClick={() => setFilter(filter === 'warning' ? 'all' : 'warning')} count={counts.warning ?? 0}>
                  <span className="h-1.5 w-1.5 rounded-full bg-amber-300" /> Warnings
                </Chip>
                <Chip active={filter === 'passed'} onClick={() => setFilter(filter === 'passed' ? 'all' : 'passed')} count={counts.passed ?? 0}>
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Passed
                </Chip>
                <Chip
                  active={filter === 'skipped'}
                  onClick={() => setFilter(filter === 'skipped' ? 'all' : 'skipped')}
                  count={(counts.notVerified ?? 0) + (counts.notApplicable ?? 0)}
                >
                  Skipped
                </Chip>
              </div>
            </>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto">
          {error && <p className="m-4 rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
          {data?.status === 'failed' && <p className="m-4 rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{data.error ?? 'The check failed.'}</p>}

          {!data && !error && <p className="p-4 text-sm text-zinc-500">Loading…</p>}

          {data && !report && !busy && data.status !== 'failed' && (
            <div className="p-8 text-center">
              <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-amber-300/10 text-amber-300">
                <Icon name="pipeline" className="h-5 w-5" />
              </span>
              <p className="mt-4 font-medium">No CI/CD report yet</p>
              <p className="mt-1 text-sm text-zinc-500">
                The check compares this repository's GitHub Actions pipeline with the real code, and looks for known attack patterns.
              </p>
              <button type="button" onClick={start} disabled={starting} className="btn btn-primary mt-5">
                Run check
              </button>
            </div>
          )}

          {busy && !report && (
            <div className="flex items-center gap-3 p-6 text-sm text-sky-300">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
              Checking the pipeline…
            </div>
          )}

          <ul>
            {visible.map((r) => {
              const st = STATUS[r.status];
              const isOpen = open === r.id;
              return (
                <li key={r.id} className="border-b border-white/[0.04]">
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : r.id)}
                    className={`block w-full px-4 py-3 text-left transition ${isOpen ? 'bg-white/[0.06]' : 'hover:bg-white/[0.03]'}`}
                  >
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${st.dot}`} />
                      <span className="text-sm font-medium text-zinc-100">{r.title}</span>
                      <span className={`ml-auto shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset ${st.pill}`}>
                        {st.label}
                      </span>
                    </div>
                    <p className={`mt-1.5 text-sm text-zinc-400 ${isOpen ? '' : 'line-clamp-2'}`}>{r.message}</p>
                    <p className="mt-1.5 text-[11px] text-zinc-600">
                      {r.category} · {SEVERITY[r.severity]} severity · weight {r.weight}
                    </p>
                  </button>
                  {isOpen && r.evidence.length > 0 && (
                    <ul className="space-y-1 px-4 pb-3">
                      {r.evidence.map((e, i) => (
                        <li key={`${e.path}:${e.line}:${i}`}>
                          <button
                            type="button"
                            onClick={() => pick(r, e)}
                            className="block w-full truncate rounded-md bg-white/[0.04] px-2 py-1.5 text-left font-mono text-[11px] text-zinc-300 hover:bg-white/[0.08]"
                            title="Open this line"
                          >
                            {e.path}:{e.line}
                            {e.text ? ` · ${e.text}` : ''}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="flex min-h-[340px] min-w-0 flex-col bg-black/20">
        {showStarter ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            <h3 className="text-sm font-semibold">Starter workflow for this repository</h3>
            <p className="mt-1 text-sm text-zinc-500">
              No pipeline exists yet. This one is generated from the detected stack ({report.starter.ecosystem}). It is a template, not AI output.
            </p>
            <CodeBlock label={report.starter.path} text={report.starter.yaml} copied={copied === 'starter'} onCopy={() => copy(report.starter.yaml, 'starter')} />
            <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-zinc-500">
              {report.starter.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        ) : (
          <CodeViewer
            key={repo.id}
            repoId={repo.id}
            selection={selection}
            emptyText="Open a rule, then click its evidence to see the exact line in the workflow."
          />
        )}
        {activeRule && (
          <div className="max-h-96 shrink-0 overflow-y-auto border-t border-white/[0.06] bg-zinc-950/60 p-4">
            <p className="text-sm font-medium">{activeRule.title}</p>
            <p className="mt-1 text-sm text-zinc-400">{activeRule.message}</p>
            <p className="mt-2 text-xs text-zinc-500">Why it matters: {activeRule.why}</p>
            {['failed', 'warning'].includes(activeRule.status) && (
              <CicdExplanation
                key={`${repo.id}:${activeRule.id}:${data.checkedAt}`}
                repoId={repo.id}
                ruleId={activeRule.id}
                cacheKey={`${repo.id}:${activeRule.id}:${data.checkedAt}`}
                cache={explanations}
              />
            )}
            {activeRule.fix && (
              <CodeBlock label="Suggested fix" text={activeRule.fix} copied={copied === activeRule.id} onCopy={() => copy(activeRule.fix, activeRule.id)} />
            )}
          </div>
        )}
      </section>
    </div>
  );
}