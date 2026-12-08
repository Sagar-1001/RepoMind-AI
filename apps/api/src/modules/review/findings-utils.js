// Pure helper: counts findings by severity and by category
export function countFindings(findings) {
  const counts = { errors: 0, warnings: 0, bug: 0, quality: 0, security: 0 };
  for (const f of findings) {
    if (f.severity === 'error') counts.errors++;
    else counts.warnings++;
    if (Object.hasOwn(counts, f.category)) counts[f.category]++;
  }
  return counts;
}