import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { isBusy } from '../lib/status.js';
import StatusBadge from '../components/StatusBadge.jsx';
import Stepper from '../components/Stepper.jsx';
import Icon from '../components/Icon.jsx';

function Stat({ label, value }) {
  return (
    <div>
      <div className="text-lg font-semibold tabular-nums text-zinc-100">{value}</div>
      <div className="text-[11px] uppercase tracking-wide text-zinc-500">{label}</div>
    </div>
  );
}

function RepoCard({ repo, working, onPost }) {
  const busy = isBusy(repo);
  const canIndex = repo.analysisStatus === 'completed' && !busy && repo.indexStatus !== 'completed';
  const failedMsg = repo.scanError || repo.analysisError || repo.indexError;
  const issues = repo.reviewedAt ? (repo.reviewStats?.findings ?? 0) : '–';

  return (
    <li className="card animate-rise flex flex-col p-5 transition hover:border-white/15">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{repo.fullName}</span>
            {repo.private && (
              <span className="inline-flex items-center gap-1 rounded bg-white/5 px-1.5 py-0.5 text-[10px] uppercase text-zinc-400">
                <Icon name="lock" className="h-3 w-3" /> private
              </span>
            )}
          </div>
          {repo.language && <p className="mt-0.5 text-xs text-zinc-500">{repo.language}</p>}
        </div>
        <StatusBadge repo={repo} />
      </div>

      <div className="mt-5 grid grid-cols-5 gap-2">
        <Stat label="Files" value={repo.fileCount} />
        <Stat label="Functions" value={repo.analysisStats?.functions ?? 0} />
        <Stat label="Routes" value={repo.analysisStats?.routes ?? 0} />
        <Stat label="Chunks" value={repo.indexStats?.chunks ?? 0} />
        <Stat label="Issues" value={issues} />
      </div>

      <div className="mt-5 border-t border-white/[0.06] pt-4">
        <Stepper repo={repo} />
      </div>

      {failedMsg && <p className="mt-3 text-xs text-red-300">{failedMsg}</p>}

      <div className="mt-5 flex flex-wrap gap-2">
        {repo.indexedAt && (
          <Link to={`/repo/${repo.id}`} className="btn btn-primary">
            <Icon name="message" /> Open chat
          </Link>
        )}
        {repo.reviewedAt && (
          <Link to={`/repo/${repo.id}/review`} className="btn btn-ghost">
            <Icon name="shield" /> Review
          </Link>
        )}
        <button
          type="button"
          disabled={busy || working === repo.id}
          onClick={() => onPost(repo.id, 'rescan')}
          className="btn btn-ghost"
        >
          <Icon name="refresh" /> Rescan
        </button>
        {canIndex && (
          <button
            type="button"
            disabled={working === repo.id}
            onClick={() => onPost(repo.id, 'index')}
            className="btn btn-ghost"
          >
            Index now
          </button>
        )}
      </div>
    </li>
  );
}

export default function ReposPage() {
  const { describeError } = useAuth();
  const [repos, setRepos] = useState(null);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(null); // id or fullName of the item being acted on
  const [picker, setPicker] = useState({ open: false, loading: false, items: [], filter: '' });

  const load = useCallback(async () => {
    try {
      setRepos(await api('/api/repositories/connected'));
      setError('');
    } catch (err) {
      setError(describeError(err));
    }
  }, [describeError]);

  useEffect(() => {
    load();
  }, [load]);

  // While anything is scanning, analyzing, indexing or reviewing, refresh every 3 seconds
  const anyBusy = repos?.some(isBusy) ?? false;
  useEffect(() => {
    if (!anyBusy) return undefined;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [anyBusy, load]);

  // Close the picker with Escape
  useEffect(() => {
    if (!picker.open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setPicker((p) => ({ ...p, open: false }));
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picker.open]);

  // Runs an API call, refreshes the list, and shows any error AFTER the refresh
  async function run(key, call) {
    setWorking(key);
    let message = '';
    try {
      await call();
    } catch (err) {
      message = describeError(err);
    }
    await load();
    if (message) setError(message);
    setWorking(null);
  }

  const post = (id, action) => run(id, () => api(`/api/repositories/${id}/${action}`, { method: 'POST' }));

  async function openPicker() {
    setPicker({ open: true, loading: true, items: [], filter: '' });
    try {
      const items = await api('/api/repositories');
      setPicker((p) => ({ ...p, loading: false, items }));
    } catch (err) {
      setPicker((p) => ({ ...p, loading: false }));
      setError(describeError(err));
    }
  }

  const connect = (fullName) =>
    run(fullName, async () => {
      await api('/api/repositories/connect', { method: 'POST', body: { fullName } });
      setPicker((p) => ({ ...p, open: false }));
    });

  const connected = useMemo(() => new Set((repos ?? []).map((r) => r.fullName.toLowerCase())), [repos]);
  const candidates = picker.items
    .filter((r) => !connected.has(r.fullName.toLowerCase()))
    .filter((r) => r.fullName.toLowerCase().includes(picker.filter.toLowerCase()));

  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Repositories</h1>
          <p className="mt-1 text-sm text-zinc-500">Connect a repo to chat with it and review its code.</p>
        </div>
        <button type="button" onClick={openPicker} className="btn btn-primary">
          <Icon name="plus" /> Add repository
        </button>
      </div>

      {error && <p className="mt-5 rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}

      <ul className="mt-8 grid gap-4 md:grid-cols-2">
        {repos === null && <li className="text-zinc-500">Loading…</li>}
        {repos?.map((r) => (
          <RepoCard key={r.id} repo={r} working={working} onPost={post} />
        ))}
      </ul>

      {repos?.length === 0 && (
        <div className="card mt-8 flex flex-col items-center p-12 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-300/10 text-amber-300">
            <Icon name="layers" className="h-6 w-6" />
          </span>
          <p className="mt-4 font-medium">No repositories yet</p>
          <p className="mt-1 text-sm text-zinc-500">Add one to start scanning, indexing and reviewing.</p>
          <button type="button" onClick={openPicker} className="btn btn-primary mt-5">
            <Icon name="plus" /> Add repository
          </button>
        </div>
      )}

      {picker.open && (
        <div
          className="animate-fade fixed inset-0 z-40 flex items-start justify-center bg-black/60 p-4 pt-[12vh] backdrop-blur-sm"
          onClick={() => setPicker((p) => ({ ...p, open: false }))}
        >
          <div
            className="card animate-rise w-full max-w-lg bg-zinc-900 p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500">
                  <Icon name="search" />
                </span>
                <input
                  autoFocus
                  value={picker.filter}
                  onChange={(e) => setPicker((p) => ({ ...p, filter: e.target.value }))}
                  placeholder="Filter your GitHub repositories…"
                  className="input !pl-9"
                />
              </div>
              <button
                type="button"
                onClick={() => setPicker((p) => ({ ...p, open: false }))}
                className="btn btn-ghost !px-2.5"
                title="Close"
              >
                <Icon name="x" />
              </button>
            </div>

            <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto">
              {picker.loading && <li className="p-3 text-sm text-zinc-400">Loading from GitHub…</li>}
              {!picker.loading && candidates.length === 0 && <li className="p-3 text-sm text-zinc-500">Nothing to add.</li>}
              {candidates.map((r) => (
                <li key={r.githubId} className="flex items-center justify-between gap-3 rounded-lg p-2.5 hover:bg-white/5">
                  <div className="min-w-0">
                    <div className="truncate text-sm">
                      {r.fullName}{' '}
                      {r.private && (
                        <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] uppercase text-zinc-400">private</span>
                      )}
                    </div>
                    {r.description && <div className="truncate text-xs text-zinc-500">{r.description}</div>}
                  </div>
                  <button
                    type="button"
                    disabled={working === r.fullName}
                    onClick={() => connect(r.fullName)}
                    className="btn btn-ghost shrink-0 !py-1"
                  >
                    {working === r.fullName ? 'Connecting…' : 'Connect'}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}