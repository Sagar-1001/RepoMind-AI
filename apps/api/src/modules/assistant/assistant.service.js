import { AppError } from '../../common/errors.js';
import { logger } from '../../common/logger.js';
import { env, isProd } from '../../config/env.js';
import { searchRepository } from '../indexing/indexing.service.js';
import { generate } from './llm.js';
import { SYSTEM_PROMPT, selectChunks, buildUserPrompt, parseAnswer } from './prompt.js';

const RETRIEVE_LIMIT = 8;
const MAX_OUTPUT_TOKENS = 1500; // includes hidden reasoning tokens

const MESSAGES = {
  insufficient_evidence: 'The indexed code does not contain enough evidence to answer this question.',
  no_valid_citations: 'The answer could not be tied to any retrieved code, so it was withheld.',
  no_matches: 'No relevant code was found for this question.',
};

// `repo` must already be ownership-checked by the caller (getOwnedRepository)
export async function askRepository(repo, question) {
  const results = await searchRepository(repo, question, RETRIEVE_LIMIT); // always scoped by repo._id
  const chunks = selectChunks(results);

  if (chunks.length === 0) {
    return { question, answered: false, reason: 'no_matches', message: MESSAGES.no_matches };
  }

  const { text, finishReason, usage } = await generate({
    system: SYSTEM_PROMPT,
    user: buildUserPrompt(question, chunks),
    maxTokens: MAX_OUTPUT_TOKENS,
  });

  if (!text.trim() && finishReason === 'length') {
    throw new AppError(502, 'The AI ran out of output budget before answering. Try a simpler question.', 'LLM_TRUNCATED');
  }

  const parsed = parseAnswer(text, chunks);

  // Development only: show why an answer was withheld. Never logged in production,
  // because the text can contain repository code.
  if (!isProd && !parsed.answered && parsed.reason === 'no_valid_citations') {
    logger.warn({ rawAnswer: text.slice(0, 600), finishReason }, 'Answer withheld: no valid citations');
  }

  return {
    question,
    ...parsed,
    ...(parsed.answered ? {} : { message: MESSAGES[parsed.reason] }),
    model: env.GROQ_MODEL,
    usage: usage && { promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens },
    retrieved: chunks.map((c) => ({ id: c.id, path: c.path, startLine: c.startLine, endLine: c.endLine })),
  };
}