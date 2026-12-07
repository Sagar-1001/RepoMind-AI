import { useCallback, useEffect, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';

const LANGS = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'typescript',
  json: 'json', md: 'markdown', yml: 'yaml', yaml: 'yaml', css: 'css', html: 'html',
};

function languageFor(path) {
  if (/(^|\/)Dockerfile$/i.test(path)) return 'dockerfile';
  return LANGS[path.split('.').pop().toLowerCase()] ?? 'plaintext';
}

// Read-only viewer: red squiggles for JSX or unresolved imports would only be noise
function configureMonaco(monaco) {
  const ts = monaco.languages?.typescript ?? monaco.typescript;
  const off = { noSemanticValidation: true, noSyntaxValidation: true };
  ts?.javascriptDefaults?.setDiagnosticsOptions(off);
  ts?.typescriptDefaults?.setDiagnosticsOptions(off);
}

export default function CodeViewer({ repoId, selection }) {
  const { describeError } = useAuth();
  const cache = useRef(new Map()); // path -> file text, so a second click does not call GitHub again
  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const decorationsRef = useRef(null);
  const [file, setFile] = useState({ status: 'idle', content: '', error: '' });

  const path = selection?.path;

  useEffect(() => {
    if (!path) return undefined;
    const cached = cache.current.get(path);
    if (cached !== undefined) {
      setFile({ status: 'ready', content: cached, error: '' });
      return undefined;
    }

    let cancelled = false;
    setFile({ status: 'loading', content: '', error: '' });
    api(`/api/repositories/${repoId}/file?path=${encodeURIComponent(path)}`)
      .then((f) => {
        cache.current.set(path, f.content);
        if (!cancelled) setFile({ status: 'ready', content: f.content, error: '' });
      })
      .catch((err) => {
        if (!cancelled) setFile({ status: 'error', content: '', error: describeError(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [repoId, path, describeError]);

  // Highlights the cited lines and scrolls them into view
  const highlight = useCallback(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || !selection) return;

    const lastLine = editor.getModel()?.getLineCount() ?? selection.endLine;
    const start = Math.min(selection.startLine, lastLine);
    const end = Math.min(selection.endLine, lastLine);

    try {
      decorationsRef.current?.clear();
    } catch {
      // the previous editor may already be disposed
    }
    decorationsRef.current = editor.createDecorationsCollection([
      {
        range: new monaco.Range(start, 1, end, 1),
        options: { isWholeLine: true, className: 'cited-line', linesDecorationsClassName: 'cited-gutter' },
      },
    ]);
    editor.revealLinesInCenter(start, end);
  }, [selection]);

  // Same file, different citation: the editor stays mounted, so re-highlight here
  useEffect(() => {
    highlight();
  }, [highlight]);

  if (!selection) {
    return (
      <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-slate-500">
        Ask a question, then click a citation to see the code here.
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-2 text-xs">
        <span className="truncate font-mono text-slate-300">{selection.path}</span>
        <span className="shrink-0 text-yellow-300">
          lines {selection.startLine}-{selection.endLine}
        </span>
      </div>
      <div className="min-h-0 flex-1">
        {file.status === 'loading' && <p className="p-4 text-sm text-slate-400">Loading file…</p>}
        {file.status === 'error' && <p className="p-4 text-sm text-red-300">{file.error}</p>}
        {file.status === 'ready' && (
          <Editor
            key={path}
            height="100%"
            theme="vs-dark"
            language={languageFor(path)}
            value={file.content}
            beforeMount={configureMonaco}
            onMount={(editor, monaco) => {
              editorRef.current = editor;
              monacoRef.current = monaco;
              decorationsRef.current = null;
              highlight();
            }}
            options={{
              readOnly: true,
              minimap: { enabled: false },
              scrollBeyondLastLine: false,
              fontSize: 13,
              automaticLayout: true,
            }}
          />
        )}
      </div>
    </div>
  );
}