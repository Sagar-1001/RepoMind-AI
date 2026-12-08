import { useEffect, useRef, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';
import Answer from '../components/Answer.jsx';
import CodeViewer from '../components/CodeViewer.jsx';
import Stepper from '../components/Stepper.jsx';
import Icon from '../components/Icon.jsx';

const SUGGESTIONS = [
  'How does authentication work?',
  'What API routes does this project expose?',
  'Where is the database configured?',
];

const toSelection = (c) => ({ path: c.path, startLine: c.startLine, endLine: c.endLine, tone: 'cite' });

function Message({ message, onCite }) {
  if (message.role === 'user') {
    return (
      <div className="animate-rise ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-zinc-800 px-4 py-2.5 text-sm text-zinc-100">
        {message.text}
      </div>
    );
  }
  if (message.error) {
    return (
      <div className="animate-rise max-w-[85%] rounded-2xl bg-red-500/10 px-4 py-2.5 text-sm text-red-300">
        {message.error}
      </div>
    );
  }
  if (message.result.answered) {
    return (
      <div className="animate-rise max-w-[95%] rounded-2xl rounded-bl-md border border-white/[0.07] bg-zinc-900/70 px-4 py-3 text-sm text-zinc-300">
        <Answer result={message.result} onCite={onCite} />
      </div>
    );
  }
  return (
    <div className="animate-rise max-w-[85%] rounded-2xl border border-amber-300/20 bg-amber-300/5 px-4 py-2.5 text-sm text-amber-200">
      {message.result.message}
    </div>
  );
}

export default function ChatPage() {
  const { repo } = useOutletContext();
  const { describeError } = useAuth();
  const id = repo.id;

  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [selection, setSelection] = useState(null);
  const bottomRef = useRef(null);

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

  if (!repo.indexedAt) {
    return (
      <div className="mx-auto max-w-lg p-10 text-center">
        <div className="card p-8">
          <p className="font-medium">Getting {repo.fullName} ready</p>
          <p className="mt-1 text-sm text-zinc-500">Chat unlocks once the repository is indexed.</p>
          <div className="mt-5 flex justify-center">
            <Stepper repo={repo} />
          </div>
          <Link to="/" className="btn btn-ghost mt-6">
            <Icon name="arrow-left" /> Back to repositories
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="grid h-full min-h-0 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <section className="flex h-[75vh] min-h-0 flex-col border-b border-white/[0.06] lg:h-auto lg:border-b-0 lg:border-r">
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          {messages.length === 0 && (
            <div className="animate-rise mx-auto max-w-md pt-8 text-center">
              <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-amber-300/10 text-amber-300">
                <Icon name="message" className="h-5 w-5" />
              </span>
              <h2 className="mt-4 text-lg font-semibold tracking-tight">Ask this repository anything</h2>
              <p className="mt-1 text-sm text-zinc-500">Answers cite the exact code they come from.</p>
              <div className="mt-6 space-y-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => send(s)}
                    className="card flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm text-zinc-300 transition hover:border-amber-300/40 hover:text-white"
                  >
                    {s}
                    <Icon name="arrow-right" className="h-4 w-4 shrink-0 text-zinc-600" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m, i) => (
            <Message key={i} message={m} onCite={(c) => setSelection(toSelection(c))} />
          ))}

          {asking && (
            <div className="flex items-center gap-1.5 px-1 text-sm text-zinc-500">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300 [animation-delay:150ms]" />
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300 [animation-delay:300ms]" />
              <span className="ml-2">Searching the code and thinking…</span>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        <div className="border-t border-white/[0.06] p-3">
          <div className="flex items-end gap-2 rounded-xl border border-white/10 bg-zinc-900/70 p-2 transition focus-within:border-amber-300/50">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              maxLength={500}
              rows={2}
              placeholder="Ask about this repository…  (Enter to send, Shift+Enter for a new line)"
              className="flex-1 resize-none bg-transparent px-2 py-1 text-sm outline-none placeholder:text-zinc-600"
            />
            <button
              type="button"
              onClick={() => send()}
              disabled={asking || input.trim().length < 3}
              className="btn btn-primary !px-3"
              title="Send"
            >
              <Icon name="send" />
            </button>
          </div>
        </div>
      </section>

      <section className="flex min-h-[340px] min-w-0 flex-col bg-black/20">
        <CodeViewer key={id} repoId={id} selection={selection} />
      </section>
    </div>
  );
}