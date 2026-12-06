import { builtinModules } from 'node:module';

const EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts', '.json'];
const BUILTINS = new Set(builtinModules);

// Normalizes a posix path without touching the file system. Returns null if it escapes the repo root.
function normalize(path) {
  const out = [];
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join('/');
}

function packageName(source) {
  const parts = source.split('/');
  return source.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

/**
 * Pure function. `fileSet` is a Set of every repo file path.
 * Returns { type: 'relative'|'external'|'builtin'|'alias', package, resolvedPath }
 */
export function resolveImport(fromPath, source, fileSet) {
  if (source.startsWith('node:')) return { type: 'builtin', package: source, resolvedPath: null };

  if (!source.startsWith('.')) {
    // "@/components/x", "~/x", "#x": project aliases from jsconfig/tsconfig, not supported yet
    if (/^(@\/|~\/|#|\$)/.test(source)) return { type: 'alias', package: null, resolvedPath: null };
    const pkg = packageName(source);
    return { type: BUILTINS.has(pkg) ? 'builtin' : 'external', package: pkg, resolvedPath: null };
  }

  const dir = fromPath.split('/').slice(0, -1).join('/');
  const base = normalize(`${dir}/${source}`);
  if (base === null) return { type: 'relative', package: null, resolvedPath: null };

  const candidates = [base];
  // TypeScript projects write "./x.js" while the real file is x.ts
  const m = base.match(/^(.*)\.(js|jsx|mjs|cjs)$/);
  if (m) candidates.push(`${m[1]}.ts`, `${m[1]}.tsx`, `${m[1]}.mts`, `${m[1]}.cts`);
  for (const ext of EXTENSIONS) candidates.push(`${base}${ext}`);
  for (const ext of EXTENSIONS) candidates.push(`${base}/index${ext}`);

  const hit = candidates.find((c) => fileSet.has(c));
  return { type: 'relative', package: null, resolvedPath: hit ?? null };
}