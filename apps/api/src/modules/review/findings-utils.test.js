import test from 'node:test';
import assert from 'node:assert/strict';
import { countFindings } from './findings-utils.js';

test('counts severities and categories', () => {
  const counts = countFindings([
    { severity: 'error', category: 'bug' },
    { severity: 'error', category: 'security' },
    { severity: 'warning', category: 'quality' },
    { severity: 'warning', category: 'quality' },
  ]);
  assert.deepEqual(counts, { errors: 2, warnings: 2, bug: 1, quality: 2, security: 1 });
});

test('an empty list gives all zeros', () => {
  assert.deepEqual(countFindings([]), { errors: 0, warnings: 0, bug: 0, quality: 0, security: 0 });
});