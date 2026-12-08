import { Navigate } from 'react-router-dom';
import { API_URL } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import Icon, { GithubMark, Logo } from '../components/Icon.jsx';

const POINTS = [
  { icon: 'message', title: 'Answers with receipts', text: 'Every claim points to a real file and line range.' },
  { icon: 'shield', title: 'Verified code review', text: 'Findings come from static analysis, not guesses.' },
  { icon: 'lock', title: 'Your token stays private', text: 'Encrypted on the server, never sent to the browser.' },
];

// A static illustration of what an answer looks like (not real data)
function Preview() {
  const lines = [
    ['64', 'const loginUser = async (req, res) => {'],
    ['65', '  const user = await User.findOne({ email });'],
    ['66', '  const ok = await compare(password, user.hash);'],
    ['67', '  if (!ok) return res.status(401).end();'],
    ['68', '  const token = signToken(user.id);'],
  ];
  return (
    <div className="card animate-rise overflow-hidden shadow-2xl shadow-black/40">
      <div className="flex items-center gap-1.5 border-b border-white/[0.06] px-4 py-3">
        <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
        <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
        <span className="h-2.5 w-2.5 rounded-full bg-zinc-700" />
        <span className="ml-3 text-xs text-zinc-500">Illustration</span>
      </div>
      <div className="space-y-3 p-4 text-sm">
        <div className="ml-auto w-fit rounded-xl bg-zinc-800 px-3 py-2 text-zinc-200">How does user login work?</div>
        <div className="rounded-xl border border-white/[0.06] bg-zinc-950/60 p-3 text-zinc-300">
          The handler looks up the user, compares the password hash, and signs a token on success{' '}
          <span className="rounded bg-amber-300/15 px-1 text-xs font-semibold text-amber-300">[1]</span>.
        </div>
        <div className="overflow-hidden rounded-lg border border-white/[0.06] bg-black/40 font-mono text-[12px]">
          <div className="border-b border-white/[0.06] px-3 py-1.5 text-zinc-400">
            <span className="text-amber-300">[1]</span> controllers/userController.js:66-68
          </div>
          {lines.map(([n, code], i) => (
            <div key={n} className={`flex gap-3 px-3 py-0.5 ${i >= 2 ? 'bg-amber-300/10' : ''}`}>
              <span className="w-5 text-right text-zinc-600">{n}</span>
              <span className="text-zinc-300">{code}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  const { user, loading, error } = useAuth();
  if (!loading && user) return <Navigate to="/" replace />;

  return (
    <div className="mx-auto grid min-h-screen max-w-6xl items-center gap-12 px-6 py-12 lg:grid-cols-2">
      <div className="animate-rise">
        <div className="flex items-center gap-3">
          <Logo className="h-9 w-9" />
          <span className="text-lg font-semibold tracking-tight">
            RepoMind <span className="text-amber-300">AI</span>
          </span>
        </div>

        <h1 className="mt-8 text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
          Understand any codebase,
          <br />
          <span className="text-amber-300">with proof.</span>
        </h1>
        <p className="mt-4 max-w-md text-zinc-400">
          Ask questions about your GitHub repositories and get answers that cite the exact lines. Review the code with
          real static analysis.
        </p>

        {error && <p className="mt-6 max-w-md rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}

        <a href={`${API_URL}/api/auth/github/login`} className="btn btn-primary mt-8 !px-5 !py-3 text-[15px]">
          <GithubMark />
          Continue with GitHub
        </a>

        <ul className="mt-10 space-y-4">
          {POINTS.map((p) => (
            <li key={p.title} className="flex gap-3">
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/5 text-amber-300">
                <Icon name={p.icon} />
              </span>
              <div>
                <p className="text-sm font-medium">{p.title}</p>
                <p className="text-sm text-zinc-500">{p.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="hidden lg:block">
        <Preview />
      </div>
    </div>
  );
}