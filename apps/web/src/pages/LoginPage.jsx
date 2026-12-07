import { Navigate } from 'react-router-dom';
import { API_URL } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';

export default function LoginPage() {
  const { user, loading, error } = useAuth();
  if (!loading && user) return <Navigate to="/" replace />;

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-900 p-8 text-center">
        <h1 className="text-3xl font-bold">
          RepoMind <span className="text-yellow-300">AI</span>
        </h1>
        <p className="mt-2 text-slate-400">
          Ask questions about your GitHub code and get answers with file and line citations.
        </p>
        {error && <p className="mt-4 rounded bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
        <a
          href={`${API_URL}/api/auth/github/login`}
          className="mt-6 inline-block rounded-lg bg-white px-5 py-2.5 font-medium text-slate-900 hover:bg-slate-200"
        >
          Continue with GitHub
        </a>
        <p className="mt-4 text-xs text-slate-500">
          Your GitHub token is encrypted on the server and never sent to the browser.
        </p>
      </div>
    </div>
  );
}