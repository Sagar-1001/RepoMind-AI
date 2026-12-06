import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyFile } from './file-filter.js';

test('keeps normal source files', () => {
  const r = classifyFile('src/app.js', 1200);
  assert.equal(r.keep, true);
  assert.equal(r.language, 'JavaScript');
});

test('keeps GitHub workflow files', () => {
  assert.equal(classifyFile('.github/workflows/ci.yml', 500).keep, true);
});

test('skips node_modules at any depth', () => {
  const r = classifyFile('packages/web/node_modules/x/index.js', 100);
  assert.deepEqual(r, { keep: false, reason: 'ignored_directory' });
});

test('skips lockfiles', () => {
  assert.equal(classifyFile('package-lock.json', 100).reason, 'lockfile');
});

test('skips minified and oversized files', () => {
  assert.equal(classifyFile('public/app.min.js', 100).reason, 'generated_file');
  assert.equal(classifyFile('data.json', 900 * 1024).reason, 'too_large');
});

test('skips images and unknown types', () => {
  assert.equal(classifyFile('logo.png', 100).reason, 'unsupported_type');
});