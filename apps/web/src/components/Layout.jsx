import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext.jsx';

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  return (
    <div className="min-h-screen">
      <header className="flex h-14 items-center justify-between border-b border-slate-800 bg-slate-900 px-4">
        <Link to="/" className="text-lg font-semibold">
          RepoMind <span className="text-yellow-300">AI</span>
        </Link>
        <div className="flex items-center gap-3 text-sm">
          {user.avatarUrl && (
            <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" className="h-7 w-7 rounded-full" />
          )}
          <span className="text-slate-300">{user.login}</span>
          <button
            type="button"
            onClick={logout}
            className="rounded border border-slate-700 px-3 py-1 hover:bg-slate-800"
          >
            Log out
          </button>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}