import { CHECKER_VERSION } from './cicd.constants.js';
import { iterCommands, iterUses, jobsOf } from './workflow-parse.js';
import { summarizeFacts } from './repo-facts.js';
import { RULES } from './rules.js';
import { computeScore } from './score.js';
import { generateStarter } from './starter.js';
function runRule(rule, ctx) {
  const base = {
    id: rule.id,
    title: rule.title,
    category: rule.category,
    severity: rule.severity,
    weight: rule.weight,
    why: rule.why,
  };
  const needsWorkflows = rule.requiresWorkflows !== false;
  let out;
  if (needsWorkflows && ctx.workflows.length === 0) {
    out = { status: 'not_applicable', message: 'There is no workflow to check.', evidence: [], fix: null };
  } else if (needsWorkflows && ctx.valid.length === 0) {
    out = {
      status: 'not_verified',
      message: 'Fix the workflow YAML errors first, then this can be checked.',
      evidence: [],
      fix: null,
    };
  } else {
    try {
      out = rule.check(ctx);
    } catch (err) {
      out = {
        status: 'not_verified',
        message: `This check could not run (${String(err.message).slice(0, 80)}).`,
        evidence: [],
        fix: null,
      };
    }
  }
  return {
    ...base,
    ...out,
    severity: out.severity ?? rule.severity,
    evidence: (out.evidence ?? []).slice(0, 12),
  };
}
const summarizeWorkflow = (w) => ({
  path: w.path,
  sha: w.sha,
  name: w.name,
  ok: w.ok,
  error: w.error,
  triggers: w.triggers,
  jobs: w.ok ? jobsOf(w).length : 0,
});

// Pure: parsed workflows + repo facts in, report out
export function analyzeCicd({ workflows, facts, repo = {} }) {
  const valid = workflows.filter((w) => w.ok);
  const ctx = {
    workflows,
    valid,
    facts,
    repo,
    commands: valid.flatMap((w) => [...iterCommands(w)]),
    uses: valid.flatMap((w) => [...iterUses(w)]),
  };
  const results = RULES.map((rule) => runRule(rule, ctx));
  return {
    checkerVersion: CHECKER_VERSION,
    ...computeScore(results),
    results,
    workflows: workflows.map(summarizeWorkflow),
    facts: summarizeFacts(facts),
    starter: workflows.length === 0 ? generateStarter(facts, repo) : null,
  };
}
