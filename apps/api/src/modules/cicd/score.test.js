import test from 'node:test';
import assert from 'node:assert/strict';
import { computeScore, gradeFor } from './score.js';
const r = (status, weight, severity = 'medium', id = 'x') => ({ id, status, weight, severity });
test('passed counts fully, warnings count half, skipped rules are left out', () => {
  assert.equal(computeScore([r('passed', 10), r('passed', 10)]).score, 100);
  const s = computeScore([r('passed', 10), r('warning', 10), r('not_verified', 50), r('not_applicable', 50)]);
  assert.equal(s.total, 20);
  assert.equal(s.score, 75);
  assert.equal(s.grade, 'C');
  assert.equal(s.counts.notVerified, 1);
  assert.equal(s.counts.notApplicable, 1);
});
test('a failed critical rule caps the score at 40', () => {
  const s = computeScore([r('passed', 90), r('failed', 10, 'critical', 'secrets')]);
  assert.equal(s.raw, 90);
  assert.equal(s.score, 40);
  assert.equal(s.grade, 'F');
  assert.deepEqual(s.cap, { severity: 'critical', limit: 40, ruleIds: ['secrets'] });
});
test('a failed high rule caps the score at 75', () => {
  const s = computeScore([r('passed', 90), r('failed', 10, 'high', 'tests')]);
  assert.equal(s.score, 75);
  assert.equal(s.grade, 'C');
});
test('nothing to score gives null, and grades follow the thresholds', () => {
  const s = computeScore([r('not_applicable', 10), r('not_verified', 10)]);
  assert.equal(s.score, null);
  assert.equal(s.grade, null);
  assert.deepEqual([95, 89, 70, 55, 54].map(gradeFor), ['A', 'B', 'C', 'D', 'F']);
});
