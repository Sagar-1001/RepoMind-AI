import test from 'node:test';
import assert from 'node:assert/strict';
import { chunkFile, splitIntoWindows } from './chunker.js';

const SAMPLE = [
  "import a from './a.js';", // 1
  '', // 2
  'export function foo() {', // 3
  '  return 1;', // 4
  '}', // 5
  '', // 6
  'const x = 5;', // 7
  'const bar = () => {', // 8
  '  return x;', // 9
  '};', // 10
  'console.log(bar());', // 11
].join('\n');

const symbols = {
  functions: [
    { name: 'foo', kind: 'function', className: null, startLine: 3, endLine: 5 },
    { name: 'bar', kind: 'arrow', className: null, startLine: 8, endLine: 10 },
  ],
  classes: [],
};

test('splitIntoWindows covers the range with overlap', () => {
  assert.deepEqual(splitIntoWindows(1, 100, 40, 4), [
    { startLine: 1, endLine: 40 },
    { startLine: 37, endLine: 76 },
    { startLine: 73, endLine: 100 },
  ]);
  assert.deepEqual(splitIntoWindows(5, 9, 40, 4), [{ startLine: 5, endLine: 9 }]);
});

test('functions become chunks and code between them becomes gap chunks', () => {
  const chunks = chunkFile({ path: 'a.js', language: 'JavaScript', text: SAMPLE, symbols });
  assert.deepEqual(
    chunks.map((c) => [c.symbolName, c.startLine, c.endLine]),
    [
      ['(top-level code)', 1, 1],
      ['foo', 3, 5],
      ['(top-level code)', 7, 7],
      ['bar', 8, 10],
      ['(top-level code)', 11, 11],
    ],
  );
});

test('every non-blank line is covered by some chunk', () => {
  const chunks = chunkFile({ path: 'a.js', language: 'JavaScript', text: SAMPLE, symbols });
  SAMPLE.split('\n').forEach((line, i) => {
    if (line.trim() === '') return;
    const n = i + 1;
    assert.ok(chunks.some((c) => c.startLine <= n && n <= c.endLine), `line ${n} is not covered`);
  });
});

test('long functions are split into named parts', () => {
  const text = Array.from({ length: 100 }, (_, i) => `// line ${i + 1}`).join('\n');
  const big = { functions: [{ name: 'big', kind: 'function', className: null, startLine: 1, endLine: 100 }], classes: [] };
  const chunks = chunkFile({ path: 'big.js', language: 'JavaScript', text, symbols: big });
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].symbolName, 'big (part 1/3)');
  assert.equal(chunks[2].endLine, 100);
});

test('methods are covered by their class, not chunked separately', () => {
  const text = ['class A {', '  m1() {}', '  m2() {}', '}'].join('\n');
  const s = {
    functions: [
      { name: 'm1', kind: 'method', className: 'A', startLine: 2, endLine: 2 },
      { name: 'm2', kind: 'method', className: 'A', startLine: 3, endLine: 3 },
    ],
    classes: [{ name: 'A', startLine: 1, endLine: 4 }],
  };
  const chunks = chunkFile({ path: 'a.js', language: 'JavaScript', text, symbols: s });
  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].symbolName, 'A');
});

test('text files are chunked in plain windows and empty files give no chunks', () => {
  const md = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join('\n');
  assert.equal(chunkFile({ path: 'README.md', language: 'Markdown', text: md, symbols: null }).length, 2);
  assert.equal(chunkFile({ path: 'x.js', language: 'JavaScript', text: '\n\n', symbols }).length, 0);
});