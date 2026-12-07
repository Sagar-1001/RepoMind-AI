import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { isBusy } from '../lib/status.js';
import StatusBadge from '../components/StatusBadge.jsx';
import Answer from '../components/Answer.jsx';
import CodeViewer from '../components/CodeViewer.jsx';

const SUGGESTIONS = [
  'How does authentication work?',
  'What API routes does this project expose?',
  'Where is the database configured?',
];

const toSelection = (c) => ({ path: c.path, startLine: c.startLine, endLine: c.endLine });

function Message({ message, onCite }) {
  if (message.role === 'user') {
    return (
      <div className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl bg-yellow-400 px-4 py-2 text-sm text-slate-900">
        {message.text}
      </div>
    );
  }
  if (message.error) {
    return <div className="max-w-[85%] rounded-2xl bg-red-500/10 px-4 py-2 text-sm text-red-300">{message.error}</div>;
  }
  if (message.result.answered) {
    return (
      <div className="max-w-[95%] rounded-2xl bg-slate-900 px-4 py-3 text-sm">
        <Answer result={message.result} onCite={onCite} />
      </div>
    );
  }
  return (
    <div className="max-w-[85%] rounded-2xl bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
      {message.result.message}
    </div>
  );
}

function Chat({ id }) {
  const { describeError } = useAuth();
  const [repo, setRepo] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [selection, setSelection] = useState(null);
  const bottomRef = useRef(null);

  // Load the repository; keep refreshing while it is being processed
  useEffect(() => {
    let cancelled = false;
    let timer;
    async function load() {
      try {
        const r = await api(`/api/repositories/${id}`);
        if (cancelled) return;
        setRepo(r);
        setLoadError('');
        if (isBusy(r)) timer = setTimeout(load, 3000);
      } catch (err) {
        if (!cancelled) setLoadError(describeError(err));
      }
    }
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, describeError]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, asking]);

  async function send(text = input) {
    const question = text.trim();
    if (question.length < 3 || asking) return;
    setInput('');
    setMessages((m) => [...m, { role: 'user', text: question }]);
    setAsking(true);
    try {
      const result = await api(`/api/repositories/${id}/ask`, { method: 'POST', body: { question } });
      setMessages((m) => [...m, { role: 'assistant', result }]);
      if (result.answered && result.citations?.length) setSelection(toSelection(result.citations[0]));
    } catch (err) {
      setMessages((m) => [...m, { role: 'assistant', error: describeError(err) }]);
    } finally {
      setAsking(false);
    }
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-xl p-8">
        <p className="rounded bg-red-500/10 p-3 text-sm text-red-300">{loadError}</p>
        <Link to="/" className="mt-4 inline-block text-sm text-yellow-300 hover:underline">
          Back to repositories
        </Link>
      </div>
    );
  }
  if (!repo) return <div className="p-8 text-slate-400">Loading…</div>;
  if (!repo.indexedAt) {
    return (
      <div className="mx-auto max-w-xl p-8 text-center">
        <p className="text-lg font-medium">{repo.fullName}</p>
        <div className="mt-3">
          <StatusBadge repo={repo} />
        </div>
        <p className="mt-4 text-sm text-slate-400">This repository is not indexed yet, so there is nothing to chat with.</p>
        <Link to="/" className="mt-4 inline-block text-sm text-yellow-300 hover:underline">
          Back to repositories
        </Link>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col lg:flex-row">
      <section className="flex min-h-0 flex-1 flex-col border-b border-slate-800 lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-2 text-sm">
          <div className="flex min-w-0 items-center gap-3">
            <Link to="/" className="text-slate-400 hover:text-slate-200">
              ←
            </Link>
            <span className="truncate font-medium">{repo.fullName}</span>
          </div>
          <StatusBadge repo={repo} />
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {messages.length === 0 && (
            <div className="space-y-2 text-sm text-slate-400">
              <p>Ask anything about this repository. Answers cite the code they come from.</p>
              <div className="flex flex-wrap gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="rounded-full border border-slate-700 px-3 py-1 text-xs hover:border-yellow-400"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages.map((m, i) => (
            <Message key={i} message={m} onCite={(c) => setSelection(toSelection(c))} />
          ))}
          {asking && <p className="text-sm text-slate-400">Searching the code and thinking…</p>}
          <div ref={bottomRef} />
        </div>

        <div className="flex items-end gap-2 border-t border-slate-800 p-3">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onKeyDown}
            maxLength={500}
            rows={2}
            placeholder="Ask about this repository… (Enter to send, Shift+Enter for a new line)"
            className="flex-1 resize-none rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm outline-none focus:border-yellow-400"
          />
          <button
            type="button"
            onClick={() => send()}
            disabled={asking || input.trim().length < 3}
            className="rounded-lg bg-yellow-400 px-4 py-2 text-sm font-medium text-slate-900 hover:bg-yellow-300 disabled:opacity-40"
          >
            Ask
          </button>
        </div>
      </section>

      <section className="flex min-h-[320px] flex-1 flex-col">
        <CodeViewer key={id} repoId={id} selection={selection} />
      </section>
    </div>
  );
}

export default function ChatPage() {
  const { id } = useParams();
  return <Chat key={id} id={id} />; // a different repository id resets the chat and the viewer
}