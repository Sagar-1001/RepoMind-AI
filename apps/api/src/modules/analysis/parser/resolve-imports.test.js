import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveImport } from './resolve-imports.js';

const files = new Set(['src/app.js', 'src/utils.js', 'src/lib/index.js', 'src/types.ts', 'data/x.json']);

test('resolves relative file with and without extension', () => {
  assert.equal(resolveImport('src/app.js', './utils.js', files).resolvedPath, 'src/utils.js');
  assert.equal(resolveImport('src/app.js', './utils', files).resolvedPath, 'src/utils.js');
});

test('resolves directory imports to index files', () => {
  assert.equal(resolveImport('src/app.js', './lib', files).resolvedPath, 'src/lib/index.js');
});

test('resolves TypeScript ./x.js to x.ts', () => {
  assert.equal(resolveImport('src/app.js', './types.js', files).resolvedPath, 'src/types.ts');
});

test('resolves parent directory imports', () => {
  assert.equal(resolveImport('src/lib/index.js', '../utils', files).resolvedPath, 'src/utils.js');
});

test('classifies external packages, builtins and aliases', () => {
  assert.deepEqual(resolveImport('a.js', 'express', files), { type: 'external', package: 'express', resolvedPath: null });
  assert.equal(resolveImport('a.js', '@scope/pkg/deep/file', files).package, '@scope/pkg');
  assert.equal(resolveImport('a.js', 'fs', files).type, 'builtin');
  assert.equal(resolveImport('a.js', 'node:path', files).type, 'builtin');
  assert.equal(resolveImport('a.js', '@/components/Button', files).type, 'alias');
});

test('missing file and root escape resolve to null', () => {
  assert.equal(resolveImport('src/app.js', './nope', files).resolvedPath, null);
  assert.equal(resolveImport('app.js', '../../outside', files).resolvedPath, null);
});