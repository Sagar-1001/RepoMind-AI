import { parseCode } from './parser.js';
import { extractSymbols } from './extract.js';

// Bump this when extraction logic changes, so cached analyses are recomputed
export const ANALYZER_VERSION = 1;

// web-tree-sitter versions differ: hasError is a method in some, a property in others
function rootHasError(root) {
  const v = root.hasError;
  return typeof v === 'function' ? root.hasError() : Boolean(v);
}

export async function analyzeSource(filePath, source) {
  const symbols = await parseCode(filePath, source, (tree) => ({
    ...extractSymbols(tree.rootNode),
    hasSyntaxErrors: rootHasError(tree.rootNode),
  }));
  if (!symbols) throw new Error('Unsupported file type');
  return { ...symbols, lineCount: source.split('\n').length, parseError: null };
}