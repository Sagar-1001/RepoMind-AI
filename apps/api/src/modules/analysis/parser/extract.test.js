import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSource } from './analyze-file.js';

const SAMPLE = `
import express from 'express';
import { a, b as c } from './utils.js';
const fs = require('fs');
const { x, y } = require('./lib');

export async function createApp(opts) {
  const app = express();
  app.get('/health', (req, res) => res.json({ ok: true }));
  app.use('/api/users', usersRouter);
  router.post('/login', login);
  return app;
}

export const helper = (n) => n * 2;
function hidden() {}

class Animal extends Base {
  constructor() { super(); }
  static create() {}
  async speak() {}
}

module.exports = { hidden };
`;

test('extracts imports of every kind', async () => {
  const r = await analyzeSource('app.js', SAMPLE);
  assert.deepEqual(r.imports.map((i) => i.source), ['express', './utils.js', 'fs', './lib']);
  assert.deepEqual(r.imports.map((i) => i.kind), ['import', 'import', 'require', 'require']);
  assert.deepEqual(r.imports[1].specifiers, ['a', 'b']);
  assert.deepEqual(r.imports[3].specifiers, ['x', 'y']);
});

test('extracts top-level functions and methods with line numbers', async () => {
  const r = await analyzeSource('app.js', SAMPLE);
  assert.deepEqual(
    r.functions.map((f) => f.name),
    ['createApp', 'helper', 'hidden', 'constructor', 'create', 'speak'],
  );
  const createApp = r.functions[0];
  assert.equal(createApp.exported, true);
  assert.equal(createApp.isAsync, true);
  assert.ok(createApp.endLine > createApp.startLine);
  assert.equal(r.functions[1].kind, 'arrow');
  assert.equal(r.functions[2].exported, false);
  assert.equal(r.functions[4].isStatic, true);
  assert.equal(r.functions[3].className, 'Animal');
});

test('extracts classes', async () => {
  const r = await analyzeSource('app.js', SAMPLE);
  assert.equal(r.classes.length, 1);
  assert.equal(r.classes[0].name, 'Animal');
  assert.equal(r.classes[0].superClass, 'Base');
  assert.deepEqual(r.classes[0].methods, ['constructor', 'create', 'speak']);
});

test('extracts routes found inside functions', async () => {
  const r = await analyzeSource('app.js', SAMPLE);
  assert.deepEqual(r.routes.map((x) => `${x.method} ${x.path}`), ['GET /health', 'USE /api/users', 'POST /login']);
  assert.equal(r.routes[0].handler, '<inline>');
  assert.equal(r.routes[1].handler, 'usersRouter');
  assert.equal(r.routes[0].confidence, 'high');
});

test('extracts ESM and CommonJS exports', async () => {
  const r = await analyzeSource('app.js', SAMPLE);
  const names = r.exports.map((e) => e.name);
  assert.ok(names.includes('createApp'));
  assert.ok(names.includes('helper'));
  assert.ok(names.includes('hidden')); // module.exports = { hidden }
});

test('does not mistake map.get("key") or axios calls for strong routes', async () => {
  const r = await analyzeSource('x.js', `
    const v = cache.get('user');
    axios.get('/api/items');
  `);
  assert.equal(r.routes.length, 1); // cache.get('user') ignored: path doesn't start with "/"
  assert.equal(r.routes[0].confidence, 'low'); // axios receiver is not router-like
});

test('flags files with syntax errors', async () => {
  const r = await analyzeSource('bad.js', 'function (((');
  assert.equal(r.hasSyntaxErrors, true);
});

test('parses TypeScript and TSX', async () => {
  const ts = await analyzeSource('x.ts', 'export interface A { n: number }\nexport type T = string;\nexport default class Foo {}');
  assert.deepEqual(ts.exports.map((e) => e.name).sort(), ['A', 'Foo', 'T']);
  const tsx = await analyzeSource('c.tsx', 'export const C = () => <div>hi</div>;');
  assert.equal(tsx.hasSyntaxErrors, false);
  assert.equal(tsx.functions[0].name, 'C');
});