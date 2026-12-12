import test from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkflow, iterCommands } from './workflow-parse.js';
const yml = (...lines) => `${lines.join('\n')}\n`;
test('a valid workflow is parsed and "on" stays a plain key', () => {
  const wf = parseWorkflow(
    yml('name: CI', 'on: [push, pull_request]', 'jobs:', '  a:', '    runs-on: ubuntu-latest'),
    'ci.yml',
  );
  assert.equal(wf.ok, true);
  assert.equal(wf.name, 'CI');
  assert.deepEqual(wf.triggers, ['push', 'pull_request']);
});
test('line numbers are found for nested keys', () => {
  const wf = parseWorkflow(
    yml('name: CI', 'on: push', 'jobs:', '  a:', '    runs-on: ubuntu-latest'),
    'ci.yml',
  );
  assert.equal(wf.locate(['jobs']), 3);
  assert.equal(wf.locate(['jobs', 'a', 'runs-on']), 5);
});
test('a YAML error is reported with a line instead of throwing', () => {
  const wf = parseWorkflow(yml('name: a', 'on: push', 'name: b'), 'bad.yml');
  assert.equal(wf.ok, false);
  assert.ok(wf.error.line >= 1);
  assert.ok(wf.error.message.length > 0);
});
test('a document that is not a mapping is rejected', () => {
  const wf = parseWorkflow(yml('- just', '- a list'), 'list.yml');
  assert.equal(wf.ok, false);
});
test('commands follow cd and working-directory', () => {
  const wf = parseWorkflow(
    yml(
      'name: CI',
      'on: push',
      'jobs:',
      '  a:',
      '    runs-on: ubuntu-latest',
      '    defaults:',
      '      run:',
      '        working-directory: app',
      '    steps:',
      '      - run: |',
      '          cd web',
      '          npm ci',
      '      - working-directory: other',
      '        run: npm test',
    ),
    'ci.yml',
  );
  const cmds = [...iterCommands(wf)].map((c) => [c.cmd, c.cwd]);
  assert.deepEqual(cmds, [
    ['npm ci', 'app/web'],
    ['npm test', 'other'],
  ]);
});
