import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { isBusy, pipeline } from '../lib/status.js';
import StatusBadge from '../components/StatusBadge.jsx';

function RepoCard({ repo, working, onPost }) {
  const busy = isBusy(repo);
  const p = pipeline(repo);
  const canIndex = repo.analysisStatus === 'completed' && !busy && repo.indexStatus !== 'completed';

  return (
    <li className="rounded-xl border border-slate-800 bg-slate-900 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-medium">{repo.fullName}</span>
            {repo.private && <span className="rounded bg-slate-700 px-1.5 py-0.5 text-[10px] uppercase">private</span>}
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {repo.fileCount} files · {repo.analysisStats?.functions ?? 0} functions · {repo.analysisStats?.routes ?? 0}{' '}
            routes · {repo.indexStats?.chunks ?? 0} chunks
          </p>
        </div>
        <StatusBadge repo={repo} />
      </div>

      {p.state === 'failed' && p.detail && <p className="mt-2 text-xs text-red-300">{p.detail}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        {repo.indexedAt && (
          <Link
            to={`/repo/${repo.id}`}
            className="rounded bg-yellow-400 px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-yellow-300"
          >
            Open chat
          </Link>
        )}
        <button
          type="button"
          disabled={busy || working === repo.id}
          onClick={() => onPost(repo.id, 'rescan')}
          className="rounded border border-slate-700 px-3 py-1.5 text-sm hover:bg-slate-800 disabled:opacity-40"
        >
          Rescan
        </button>
        {canIndex && (
          <button
            type="button"
            disabled={working === repo.id}
            onClick={() => onPost(repo.id, 'index')}
            className="rounded border border-slate-700 px-3 py-1.5 text-sm hover:bg-slate-800 disabled:opacity-40"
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

  // While anything is scanning, analyzing or indexing, refresh every 3 seconds
  const anyBusy = repos?.some(isBusy) ?? false;
  useEffect(() => {
    if (!anyBusy) return undefined;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [anyBusy, load]);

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
    <div className="mx-auto max-w-4xl p-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Your repositories</h1>
        <button
          type="button"
          onClick={openPicker}
          className="rounded-lg bg-yellow-400 px-4 py-2 text-sm font-medium text-slate-900 hover:bg-yellow-300"
        >
          Add repository
        </button>
      </div>

      {error && <p className="mt-4 rounded bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}

      {picker.open && (
        <div className="mt-4 rounded-xl border border-slate-700 bg-slate-900 p-4">
          <div className="flex items-center gap-2">
            <input
              value={picker.filter}
              onChange={(e) => setPicker((p) => ({ ...p, filter: e.target.value }))}
              placeholder="Filter your GitHub repositories…"
              className="flex-1 rounded border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-yellow-400"
            />
            <button
              type="button"
              onClick={() => setPicker((p) => ({ ...p, open: false }))}
              className="text-sm text-slate-400 hover:text-slate-200"
            >
              Close
            </button>
          </div>
          <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto">
            {picker.loading && <li className="p-2 text-sm text-slate-400">Loading from GitHub…</li>}
            {!picker.loading && candidates.length === 0 && <li className="p-2 text-sm text-slate-400">Nothing to add.</li>}
            {candidates.map((r) => (
              <li key={r.githubId} className="flex items-center justify-between gap-3 rounded p-2 hover:bg-slate-800">
                <div className="min-w-0">
                  <div className="truncate text-sm">
                    {r.fullName}{' '}
                    {r.private && <span className="rounded bg-slate-700 px-1.5 py-0.5 text-[10px] uppercase">private</span>}
                  </div>
                  {r.description && <div className="truncate text-xs text-slate-500">{r.description}</div>}
                </div>
                <button
                  type="button"
                  disabled={working === r.fullName}
                  onClick={() => connect(r.fullName)}
                  className="shrink-0 rounded border border-slate-600 px-3 py-1 text-sm hover:bg-slate-700 disabled:opacity-40"
                >
                  {working === r.fullName ? 'Connecting…' : 'Connect'}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ul className="mt-6 space-y-3">
        {repos === null && <li className="text-slate-400">Loading…</li>}
        {repos?.length === 0 && (
          <li className="rounded-xl border border-dashed border-slate-700 p-6 text-center text-slate-400">
            No repositories yet. Click Add repository to connect one.
          </li>
        )}
        {repos?.map((r) => (
          <RepoCard key={r.id} repo={r} working={working} onPost={post} />
        ))}
      </ul>
    </div>
  );
}