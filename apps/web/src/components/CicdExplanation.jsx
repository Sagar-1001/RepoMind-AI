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
  img: () => null,
  code: ({ children }) => (
    <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-[0.85em] text-violet-100">{children}</code>
  ),
  pre: ({ children }) => (
    <pre className="my-2 overflow-x-auto rounded-lg border border-white/[0.06] bg-black/40 p-3 font-mono text-xs [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-zinc-200">
      {children}
    </pre>
  ),
};

// Violet on purpose: the rules decide the result (green), an AI only explains it (violet).
// The parent gives this component a key, so another rule or a new check starts fresh.
export default function CicdExplanation({ repoId, ruleId, cacheKey, cache }) {
  const { describeError } = useAuth();
  const [state, setState] = useState(() =>
    cache.current.has(cacheKey)
      ? { status: 'ready', result: cache.current.get(cacheKey), error: '' }
      : { status: 'idle', result: null, error: '' },
  );

  async function explain() {
    setState({ status: 'loading', result: null, error: '' });
    try {
      const result = await api(`/api/repositories/${repoId}/cicd/explain`, { method: 'POST', body: { ruleId } });
      cache.current.set(cacheKey, result);
      setState({ status: 'ready', result, error: '' });
    } catch (err) {
      setState({ status: 'error', result: null, error: describeError(err) });
    }
  }

  return (
    <div className="mt-3">
      {state.status !== 'ready' && (
        <button type="button" onClick={explain} disabled={state.status === 'loading'} className="btn btn-ghost !py-1.5">
          {state.status === 'loading' ? (
            <>
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
              Explaining…
            </>
          ) : state.status === 'error' ? (
            'Try again'
          ) : (
            '✦ Explain with AI'
          )}
        </button>
      )}

      {state.status === 'error' && <p className="mt-2 rounded-lg bg-red-500/10 p-3 text-sm text-red-300">{state.error}</p>}

      {state.status === 'ready' && (
        <div className="animate-fade rounded-lg border border-violet-400/20 bg-violet-400/5 p-3 text-sm text-zinc-300">
          <p className="mb-2 text-[11px] font-medium text-violet-300">✦ AI explanation</p>
          <ReactMarkdown components={components}>{state.result.explanation}</ReactMarkdown>
          <p className="mt-3 text-[11px] text-zinc-600">
            {state.result.model}
            {state.result.cached ? ' · cached' : ''} · can be wrong · the result itself comes from fixed rules
          </p>
        </div>
      )}
    </div>
  );
}
