// The score is a fixed formula. No AI is involved.

//   passed = full weight, warning = half, failed = 0.

//   not_applicable and not_verified rules are left out, so they never help or hurt.

//   A failed critical rule caps the score at 40, a failed high rule at 75.
const SCORED = new Set(['passed', 'warning', 'failed']);
export const CAPS = [
  ['critical', 40],
  ['high', 75],
];
const GRADES = [
  [90, 'A'],
  [80, 'B'],
  [70, 'C'],
  [55, 'D'],
];
export const gradeFor = (score) =>
  score === null ? null : (GRADES.find(([min]) => score >= min)?.[1] ?? 'F');
export function computeScore(results) {
  const counts = {
    passed: results.filter((r) => r.status === 'passed').length,
    warning: results.filter((r) => r.status === 'warning').length,
    failed: results.filter((r) => r.status === 'failed').length,
    notVerified: results.filter((r) => r.status === 'not_verified').length,
    notApplicable: results.filter((r) => r.status === 'not_applicable').length,
  };
  const scored = results.filter((r) => SCORED.has(r.status));
  const total = scored.reduce((sum, r) => sum + r.weight, 0);
  if (!scored.length || total === 0) {
    return { score: null, grade: null, raw: null, earned: 0, total: 0, cap: null, counts };
  }
  const earned = scored.reduce(
    (sum, r) => sum + (r.status === 'passed' ? r.weight : r.status === 'warning' ? r.weight / 2 : 0),
    0,
  );
  const raw = Math.round((earned / total) * 100);
  let cap = null;
  for (const [severity, limit] of CAPS) {
    const hits = scored.filter((r) => r.status === 'failed' && r.severity === severity);
    if (hits.length) {
      cap = { severity, limit, ruleIds: hits.map((h) => h.id) };
      break;
    }
  }
  const score = cap ? Math.min(raw, cap.limit) : raw;
  return { score, grade: gradeFor(score), raw, earned, total, cap, counts };
}
