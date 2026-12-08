import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';
import Icon, { Logo } from './Icon.jsx';

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-white/[0.06] bg-zinc-950/80 px-4 backdrop-blur">
        <Link to="/" className="flex items-center gap-2.5">
          <Logo className="h-7 w-7" />
          <span className="text-[15px] font-semibold tracking-tight">
            RepoMind <span className="text-amber-300">AI</span>
          </span>
        </Link>
        <div className="flex items-center gap-3 text-sm">
          <div className="flex items-center gap-2 rounded-full border border-white/10 py-1 pl-1 pr-3">
            {user.avatarUrl ? (
              <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" className="h-6 w-6 rounded-full" />
            ) : (
              <span className="h-6 w-6 rounded-full bg-zinc-700" />
            )}
            <span className="text-zinc-300">{user.login}</span>
          </div>
          <button type="button" onClick={logout} className="btn btn-ghost !px-2.5 !py-1.5" title="Log out">
            <Icon name="logout" />
            <span className="hidden sm:inline">Log out</span>
          </button>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}