import { AppError } from '../../common/errors.js';
import { env } from '../../config/env.js';
import { getGithubTokenForUser } from '../auth/auth.service.js';
import { fetchBlobText } from '../github/github.client.js';
import { generate } from '../assistant/llm.js';
import { FileReview } from './file-review.model.js';
import { REVIEWER_VERSION } from './review.constants.js';
import { EXPLAIN_SYSTEM_PROMPT, extractSnippet, buildExplainPrompt } from './explain-prompt.js';

const MAX_OUTPUT_TOKENS = 1000; // includes hidden reasoning tokens
const CACHE_LIMIT = 300;

// Same finding on the same file version gives the same explanation, so do not pay for it twice.
// In memory: it is lost on restart, which is fine for a cache.
const cache = new Map();

function remember(key, value) {
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value); // drop the oldest
  cache.set(key, value);
}

// `repo` must already be ownership-checked by the caller (getOwnedRepository)
export async function explainFinding(repo, userId, { path, ruleId, line, column }) {
  // The finding must really exist in OUR stored review. Nothing about it is taken from the browser.
  const review = await FileReview.findOne({ repositoryId: repo._id, path }).lean();
  const finding = review?.findings?.find(
    (f) => f.ruleId === ruleId && f.line === line && (column === undefined || f.column === column),
  );
  if (!review || !finding) throw new AppError(404, 'Finding not found. Re-run the review and try again.', 'NOT_FOUND');

  const key = `${repo._id}:${review.sha}:${REVIEWER_VERSION}:${ruleId}:${finding.line}:${finding.column}`;
  const hit = cache.get(key);
  if (hit) return { ...hit, cached: true };

  // Download the exact file version that was reviewed, so line numbers match
  const token = await getGithubTokenForUser(userId);
  const source = await fetchBlobText(repo.fullName, review.sha, token);
  const snippet = extractSnippet(source, finding.line);

  const { text, finishReason, usage } = await generate({
    system: EXPLAIN_SYSTEM_PROMPT,
    user: buildExplainPrompt({ ...finding, path }, snippet),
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
    source: 'ai', // never mixed up with verified ESLint findings
    explanation: text.trim(),
    finding: { path, ruleId: finding.ruleId, line: finding.line, severity: finding.severity },
    snippet: { startLine: snippet.startLine, endLine: snippet.endLine },
    model: env.GROQ_MODEL,
    usage: usage && { promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens },
    cached: false,
  };
  remember(key, result);
  return result;
}