import test from 'node:test';
import assert from 'node:assert/strict';
import { lintSource } from './lint-file.js';
import { MAX_FINDINGS_PER_FILE } from './review.constants.js';

const ids = (findings) => findings.map((f) => f.ruleId);

test('clean modern code has no findings', () => {
  assert.deepEqual(lintSource('export function add(a, b) {\n  return a + b;\n}\n', 'src/add.js'), []);
});

test('undefined variable is a bug-level error with the right line', () => {
  const f = lintSource('const ok = 1;\nexport const a = missingVar + ok;\n', 'src/a.js');
  assert.equal(f.length, 1);
  assert.equal(f[0].ruleId, 'no-undef');
  assert.equal(f[0].severity, 'error');
  assert.equal(f[0].category, 'bug');
  assert.equal(f[0].line, 2);
});

test('eval is reported as a security error', () => {
  const f = lintSource("export const r = eval('1 + 1');\n", 'src/e.js');
  assert.deepEqual(ids(f), ['no-eval']);
  assert.equal(f[0].category, 'security');
  assert.equal(f[0].severity, 'error');
});

test('unused variable is a quality warning', () => {
  const f = lintSource('function f() {\n  const unused = 1;\n  return 2;\n}\nexport default f;\n', 'src/u.js');
  assert.deepEqual(ids(f), ['no-unused-vars']);
  assert.equal(f[0].severity, 'warning');
  assert.equal(f[0].line, 2);
});

test('loose equality is a warning', () => {
  const f = lintSource('export const same = (a, b) => a == b;\n', 'src/q.js');
  assert.deepEqual(ids(f), ['eqeqeq']);
});

test('JSX parses inside a plain .js file', () => {
  assert.deepEqual(lintSource('export const el = <div className="a">hi</div>;\n', 'src/App.js'), []);
});

test('CommonJS with require and module.exports is fine', () => {
  const code = "const fs = require('fs');\nmodule.exports = { read: () => fs.readFileSync(__filename) };\n";
  assert.deepEqual(lintSource(code, 'server/read.js'), []);
});

test('CommonJS-only syntax (top-level return) is handled by the retry', () => {
  const code = "const a = require('a');\nif (!a) return;\nmodule.exports = a;\n";
  assert.deepEqual(lintSource(code, 'server/early.js'), []);
});

test('a real syntax error becomes one parse-error warning with its line', () => {
  const f = lintSource('const a = 1;\nexport const = ;\n', 'src/bad.js');
  assert.equal(f.length, 1);
  assert.equal(f[0].ruleId, 'parse-error');
  assert.equal(f[0].severity, 'warning');
  assert.equal(f[0].line, 2);
});

test('eslint-disable comments in the code cannot switch our rules off', () => {
  const f = lintSource('/* eslint-disable */\nmissing();\n', 'src/sneaky.js');
  assert.ok(ids(f).includes('no-undef'));
});

test('paths with glob characters work, because ESLint only sees a fake name', () => {
  const f = lintSource('export const a = undefinedThing;\n', 'pages/[id].js');
  assert.ok(ids(f).includes('no-undef'));
});

test('findings per file are capped', () => {
  const code = Array.from({ length: MAX_FINDINGS_PER_FILE + 100 }, (_, i) => `missing${i}();`).join('\n');
  assert.equal(lintSource(code, 'src/huge.js').length, MAX_FINDINGS_PER_FILE);
});