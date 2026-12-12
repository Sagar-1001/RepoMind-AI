import { AppError } from '../../common/errors.js';
import { env } from '../../config/env.js';
import { getGithubTokenForUser } from '../auth/auth.service.js';
import { fetchBlobText } from '../github/github.client.js';
import { generate } from '../assistant/llm.js';
import { CicdReport } from './cicd-report.model.js';
import { CICD_EXPLAIN_SYSTEM_PROMPT, MAX_EVIDENCE, buildCicdExplainPrompt, excerptFor } from './explain-prompt.js';

const MAX_OUTPUT_TOKENS = 1000; // includes hidden reasoning tokens
const CACHE_LIMIT = 300;
// The problem lines of this rule ARE the secrets, so no code is sent for it
const NO_CODE_RULES = new Set(['no-hardcoded-secrets']);

// In memory: it is lost on restart, which is fine for a cache
const cache = new Map();

function remember(key, value) {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value); // drop the oldest
  cache.set(key, value);
}

async function loadSnippets(repo, userId, report, rule) {
  if (NO_CODE_RULES.has(rule.id)) return [];
  const shaOf = new Map(report.workflows.map((w) => [w.path, w.sha]));
  const wanted = (rule.evidence ?? []).filter((e) => shaOf.get(e.path)).slice(0, MAX_EVIDENCE);
  if (!wanted.length) return [];

  // Download the exact file versions that were checked, so line numbers match
  const token = await getGithubTokenForUser(userId);
  const sources = new Map();
  const snippets = [];
  for (const e of wanted) {
    const sha = shaOf.get(e.path);
    if (!sources.has(sha)) sources.set(sha, await fetchBlobText(repo.fullName, sha, token));
    snippets.push({ path: e.path, ...excerptFor(sources.get(sha), e.line) });
  }
  return snippets;
}

// `repo` must already be ownership-checked by the caller (getOwnedRepository)
export async function explainCicdRule(repo, userId, ruleId) {
  // The result must exist in OUR stored report. Only the rule id comes from the browser.
  const report = await CicdReport.findOne({ repositoryId: repo._id }).lean();
  const rule = report?.results?.find((r) => r.id === ruleId);
  if (!rule) throw new AppError(404, 'Result not found. Re-run the check and try again.', 'NOT_FOUND');
  if (!['failed', 'warning'].includes(rule.status)) {
    throw new AppError(400, 'Only failed checks and warnings can be explained', 'NOTHING_TO_EXPLAIN');
  }

  const key = `${repo._id}:${report.inputsHash}:${ruleId}`;
  const hit = cache.get(key);
  if (hit) return { ...hit, cached: true };

  const snippets = await loadSnippets(repo, userId, report, rule);
  const { text, finishReason } = await generate({
    system: CICD_EXPLAIN_SYSTEM_PROMPT,
    user: buildCicdExplainPrompt(rule, snippets),
    maxTokens: MAX_OUTPUT_TOKENS,
  });

  if (!text.trim()) {
    const msg =
      finishReason === 'length'
        ? 'The AI ran out of output budget before answering. Try again.'
        : 'The AI returned an empty answer. Try again.';
    throw new AppError(502, msg, 'LLM_TRUNCATED');
  }

  const result = {
    source: 'ai', // never mixed up with the rule engine's verdict
    explanation: text.trim(),
    ruleId,
    model: env.GROQ_MODEL,
    cached: false,
  };
  remember(key, result);
  return result;
}
