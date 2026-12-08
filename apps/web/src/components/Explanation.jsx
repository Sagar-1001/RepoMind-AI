import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';

// The text comes from an LLM and is untrusted: react-markdown never renders raw HTML,
// and links are dropped (only their text is shown).
const components = {
  p: ({ children }) => <p className="mb-2 leading-relaxed last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="mb-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2 list-decimal space-y-1 pl-5">{children}</ol>,
  strong: ({ children }) => <strong className="font-semibold text-zinc-50">{children}</strong>,
  a: ({ children }) => <span>{children}</span>,
  code: ({ children }) => (
    <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-[0.85em] text-violet-100">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="my-2 overflow-x-auto rounded-lg border border-white/[0.06] bg-black/40 p-3 font-mono text-xs [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-zinc-200">
      {children}
    </pre>
  ),
};

function Sparkle({ className = 'h-3.5 w-3.5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9L12 2zM19 15l.9 2.6 2.6.9-2.6.9L19 22l-.9-2.6-2.6-.9 2.6-.9L19 15z" />
    </svg>
  );
}

const keyOf = (f) => `${f.path}:${f.line}:${f.column}:${f.ruleId}`;

// Violet on purpose: the green "Verified" label means a tool found it, violet means an AI wrote it.
// The parent gives this component a key, so a new selected finding starts fresh.
export default function Explanation({ repoId, finding, cache }) {
  const { describeError } = useAuth();
  const key = keyOf(finding);
  const [state, setState] = useState(() =>
    cache.current.has(key)
      ? { status: 'ready', result: cache.current.get(key), error: '' }
      : { status: 'idle', result: null, error: '' },
  );

  async function explain() {
    setState({ status: 'loading', result: null, error: '' });
    try {
      const result = await api(`/api/repositories/${repoId}/findings/explain`, {
        method: 'POST',
        body: { path: finding.path, ruleId: finding.ruleId, line: finding.line, column: finding.column },
      });
      cache.current.set(key, result);
      setState({ status: 'ready', result, error: '' });
    } catch (err) {
      setState({ status: 'error', result: null, error: describeError(err) });
    }
  }

  return (
    <div className="p-4">
      <div className="flex items-center justify-between gap-3">
        <span
          className="inline-flex items-center gap-1.5 rounded-full bg-violet-400/10 px-2 py-0.5 text-[11px] font-medium text-violet-300 ring-1 ring-inset ring-violet-400/20"
          title="Written by an AI model. It can be wrong. The finding itself comes from ESLint."
        >
          <Sparkle /> AI explanation
        </span>
        {state.status !== 'ready' && (
          <button type="button" onClick={explain} disabled={state.status === 'loading'} className="btn btn-ghost !py-1.5">
            {state.status === 'loading' ? (
              <>
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
                Explaining…
              </>
            ) : (
              <>
                <Sparkle /> {state.status === 'error' ? 'Try again' : 'Explain with AI'}
              </>
            )}
          </button>
        )}
      </div>

      {state.status === 'idle' && (
        <p className="mt-3 text-sm text-zinc-500">
          Get a plain-language explanation of <span className="font-mono text-zinc-300">{finding.ruleId}</span> and how to fix it.
        </p>
      )}

      {state.status === 'error' && <p className="mt-3 rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{state.error}</p>}

      {state.status === 'ready' && (
        <div className="animate-fade mt-3 text-sm text-zinc-300">
          <ReactMarkdown components={components}>{state.result.explanation}</ReactMarkdown>
          <p className="mt-3 text-[11px] text-zinc-600">
            AI-generated from lines {state.result.snippet.startLine}-{state.result.snippet.endLine} · {state.result.model}
            {state.result.cached ? ' · cached' : ''} · can be wrong
          </p>
        </div>
      )}
    </div>
  );
}