import ReactMarkdown from 'react-markdown';

// Turns "[1]" into a link "#cite-1" so it can be clicked. Code spans and blocks are left untouched.
function linkCitations(text) {
  return text
    .split(/(```[\s\S]*?```|`[^`\n]*`)/g)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(/\[(\d{1,2})\]/g, '[\\[$1\\]](#cite-$1)')))
    .join('');
}

const Heading = ({ children }) => <p className="mb-1 mt-3 font-semibold text-slate-50">{children}</p>;

const baseComponents = {
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="mb-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="mb-2 list-decimal space-y-1 pl-5">{children}</ol>,
  strong: ({ children }) => <strong className="font-semibold text-slate-50">{children}</strong>,
  h1: Heading,
  h2: Heading,
  h3: Heading,
  code: ({ children }) => <code className="rounded bg-slate-800 px-1 py-0.5 text-[0.85em]">{children}</code>,
  pre: ({ children }) => (
    <pre className="my-2 overflow-x-auto rounded bg-slate-950 p-3 text-xs [&_code]:bg-transparent [&_code]:p-0">
      {children}
    </pre>
  ),
};

// The answer text comes from an LLM and is untrusted: react-markdown never renders raw HTML,
// and we render no links from it except our own citation markers.
export default function Answer({ result, onCite }) {
  const byId = new Map(result.citations.map((c) => [c.id, c]));

  const components = {
    ...baseComponents,
    a: ({ href, children }) => {
      const match = /^#cite-(\d+)$/.exec(href ?? '');
      const citation = match ? byId.get(Number(match[1])) : null;
      if (!citation) return <span>{children}</span>;
      return (
        <button
          type="button"
          onClick={() => onCite(citation)}
          title={`${citation.path}:${citation.startLine}-${citation.endLine}`}
          className="mx-0.5 rounded bg-yellow-400/20 px-1 text-xs font-semibold text-yellow-300 hover:bg-yellow-400/30"
        >
          {children}
        </button>
      );
    },
  };

  const tokens = result.usage ? result.usage.promptTokens + result.usage.completionTokens : null;

  return (
    <div>
      <ReactMarkdown components={components}>{linkCitations(result.answer)}</ReactMarkdown>
      <div className="mt-3 flex flex-wrap gap-2">
        {result.citations.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => onCite(c)}
            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-left text-xs hover:border-yellow-400"
          >
            <span className="font-semibold text-yellow-300">[{c.id}]</span> {c.path}:{c.startLine}-{c.endLine}
          </button>
        ))}
      </div>
      {tokens !== null && <p className="mt-2 text-[11px] text-slate-500">{tokens} tokens · {result.model}</p>}
    </div>
  );
}