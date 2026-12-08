import { useCallback, useEffect, useRef, useState } from 'react';
import Editor from '@monaco-editor/react';
import { api } from '../lib/api.js';
import { useAuth } from '../auth/AuthContext.jsx';

const LANGS = {
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  json: 'json',
  md: 'markdown',
  yml: 'yaml',
  yaml: 'yaml',
  css: 'css',
  html: 'html',
};

// selection.tone picks the highlight colour: cite (yellow), error (red) or warning (amber)
const TONES = {
  cite: ['cited-line', 'cited-gutter', 'text-amber-300'],
  error: ['finding-error-line', 'finding-error-gutter', 'text-red-300'],
  warning: ['finding-warning-line', 'finding-warning-gutter', 'text-amber-200'],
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

  monaco.editor.defineTheme('repomind', {
    base: 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': '#0b0b0e',
      'editorGutter.background': '#0b0b0e',
      'editorLineNumber.foreground': '#52525b',
      'editorLineNumber.activeForeground': '#a1a1aa',
      'editor.lineHighlightBackground': '#00000000',
    },
  });
}

export default function CodeViewer({ repoId, selection, emptyText = 'Ask a question, then click a citation to see the code here.' }) {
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

  // Highlights the selected lines and scrolls them into view
  const highlight = useCallback(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || !selection) return;

    const [lineClass, gutterClass] = TONES[selection.tone] ?? TONES.cite;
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
        options: { isWholeLine: true, className: lineClass, linesDecorationsClassName: gutterClass },
      },
    ]);
    editor.revealLinesInCenter(start, end);
  }, [selection]);

  // Same file, different selection: the editor stays mounted, so re-highlight here
  useEffect(() => {
    highlight();
  }, [highlight]);

  if (!selection) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-zinc-500">{emptyText}</div>
    );
  }

  const accent = (TONES[selection.tone] ?? TONES.cite)[2];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-2 text-xs">
        <span className="truncate font-mono text-zinc-300">{selection.path}</span>
        <span className={`shrink-0 font-mono ${accent}`}>
          {selection.startLine === selection.endLine
            ? `line ${selection.startLine}`
            : `lines ${selection.startLine}-${selection.endLine}`}
        </span>
      </div>
      <div className="min-h-0 flex-1">
        {file.status === 'loading' && <p className="p-4 text-sm text-zinc-500">Loading file…</p>}
        {file.status === 'error' && <p className="p-4 text-sm text-red-300">{file.error}</p>}
        {file.status === 'ready' && (
          <Editor
            key={path}
            height="100%"
            theme="repomind"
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
              fontFamily: "'JetBrains Mono', Consolas, monospace",
              padding: { top: 12 },
              renderLineHighlight: 'none',
              automaticLayout: true,
            }}
          />
        )}
      </div>
    </div>
  );
}