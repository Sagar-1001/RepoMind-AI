import { createRequire } from 'node:module';
import Parser from 'web-tree-sitter';

const require = createRequire(import.meta.url);

const GRAMMAR_FILES = {
  javascript: 'tree-sitter-javascript.wasm', // also handles JSX
  typescript: 'tree-sitter-typescript.wasm',
  tsx: 'tree-sitter-tsx.wasm',
};

const EXTENSION_TO_GRAMMAR = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', mts: 'typescript', cts: 'typescript',
  tsx: 'tsx',
};

export function grammarForPath(filePath) {
  const dot = filePath.lastIndexOf('.');
  if (dot < 0) return null;
  return EXTENSION_TO_GRAMMAR[filePath.slice(dot + 1).toLowerCase()] ?? null;
}

let initPromise = null;
const parserCache = new Map(); // grammar name -> Promise<Parser>

function getParser(grammar) {
  if (!initPromise) initPromise = Parser.init(); // loads the WASM runtime once
  if (!parserCache.has(grammar)) {
    parserCache.set(
      grammar,
      (async () => {
        await initPromise;
        const wasmPath = require.resolve(`tree-sitter-wasms/out/${GRAMMAR_FILES[grammar]}`);
        const language = await Parser.Language.load(wasmPath);
        const parser = new Parser();
        parser.setLanguage(language);
        // Untrusted input: never let one file hog the CPU (guarded: not every version has it)
        if (typeof parser.setTimeoutMicros === 'function') parser.setTimeoutMicros(2_000_000);
        return parser;
      })(),
    );
  }
  return parserCache.get(grammar);
}

/**
 * Parses `source`, runs `visit(tree)` synchronously, then frees the tree.
 * WASM memory is NOT garbage collected, so tree.delete() is mandatory.
 * Returns null for unsupported file types.
 */
export async function parseCode(filePath, source, visit) {
  const grammar = grammarForPath(filePath);
  if (!grammar) return null;

  const parser = await getParser(grammar);
  const tree = parser.parse(source);
  if (!tree) throw new Error('Parsing timed out');
  try {
    return visit(tree);
  } finally {
    tree.delete();
  }
}