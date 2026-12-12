import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { isBusy } from '../lib/status.js';
import StatusBadge from '../components/StatusBadge.jsx';
import Icon from '../components/Icon.jsx';

const tabClass = ({ isActive }) =>
  `flex items-center gap-2 border-b-2 px-3 pb-2.5 pt-2 text-sm font-medium transition ${
    isActive ? 'border-amber-300 text-white' : 'border-transparent text-zinc-500 hover:text-zinc-200'
  }`;

function RepoShell({ id }) {
  const { describeError } = useAuth();
  const [repo, setRepo] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [cicd, setCicd] = useState(null); // { status, score, grade } for the tab badge

  const load = useCallback(async () => {
    try {
      const r = await api(`/api/repositories/${id}`);
      setRepo(r);
      setLoadError('');
      return r;
    } catch (err) {
      setLoadError(describeError(err));
      return null;
    }
  }, [id, describeError]);

  useEffect(() => {
    load();
  }, [load]);

  // The CI/CD tab keeps this summary fresh once it is opened. Here we only load it once.
  useEffect(() => {
    let cancelled = false;
    api(`/api/repositories/${id}/cicd`)
      .then((d) => {
        if (!cancelled) setCicd({ status: d.status, score: d.report?.score ?? null, grade: d.report?.grade ?? null });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Refresh every 3 seconds, but only while something is being processed
  const busy = repo ? isBusy(repo) : false;
  useEffect(() => {
    if (!busy) return undefined;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [busy, load]);

  if (loadError && !repo) {
    return (
      <div className="mx-auto max-w-xl p-8">
        <p className="rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{loadError}</p>
        <Link to="/" className="btn btn-ghost mt-4">
          <Icon name="arrow-left" /> Back to repositories
        </Link>
      </div>
    );
  }
  if (!repo) return <div className="p-8 text-zinc-500">Loading…</div>;

  const issues = repo.reviewedAt ? repo.reviewStats?.findings : null;
  const hasScore = cicd?.score !== null && cicd?.score !== undefined;

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col">
      <div className="border-b border-white/[0.06] bg-zinc-950/60 px-4 pt-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Link to="/" className="btn btn-ghost !px-2 !py-1.5" title="All repositories">
              <Icon name="arrow-left" />
            </Link>
            <span className="truncate font-medium">{repo.fullName}</span>
          </div>
          <StatusBadge repo={repo} />
        </div>
        <nav className="mt-3 flex gap-1 overflow-x-auto">
          <NavLink to={`/repo/${id}`} end className={tabClass}>
            <Icon name="message" /> Chat
          </NavLink>
          <NavLink to={`/repo/${id}/review`} className={tabClass}>
            <Icon name="shield" /> Code review
            {issues !== null && issues !== undefined && (
              <span className="rounded-full bg-white/10 px-1.5 text-[11px] tabular-nums text-zinc-300">{issues}</span>
            )}
          </NavLink>
          <NavLink to={`/repo/${id}/cicd`} className={tabClass}>
            <Icon name="pipeline" /> CI/CD
            {hasScore && (
              <span className="rounded-full bg-white/10 px-1.5 text-[11px] tabular-nums text-zinc-300">
                {cicd.grade} · {cicd.score}
              </span>
            )}
          </NavLink>
        </nav>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto lg:overflow-hidden">
        <Outlet context={{ repo, reload: load, cicd, setCicd }} />
      </div>
    </div>
  );
}

export default function RepoLayout() {
  const { id } = useParams();
  return <RepoShell key={id} id={id} />; // a different repository id resets everything below
}