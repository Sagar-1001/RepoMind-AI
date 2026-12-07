import { env } from '../../config/env.js';
import { AppError } from '../../common/errors.js';
import { logger } from '../../common/logger.js';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const TIMEOUT_MS = 60_000;

// Provider interface: ({ system, user, maxTokens }) -> { text, finishReason, usage }
async function groqComplete({ system, user, maxTokens }) {
  if (!env.GROQ_API_KEY) {
    throw new AppError(503, 'The AI assistant is not configured on this server', 'LLM_NOT_CONFIGURED');
  }

  const body = {
    model: env.GROQ_MODEL,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    temperature: 0.2,
    max_tokens: maxTokens, // for reasoning models this includes the hidden thinking tokens
  };
  // gpt-oss models think before answering; "low" keeps that cheap
  if (env.GROQ_MODEL.startsWith('openai/gpt-oss')) body.reasoning_effort = 'low';

  let res;
  try {
    res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    logger.warn({ err: err.message }, 'LLM request failed');
    throw new AppError(502, 'The AI service could not be reached', 'LLM_UNREACHABLE');
  }

  if (res.status === 429) {
    const wait = Number(res.headers.get('retry-after'));
    const hint = Number.isFinite(wait) && wait > 0 ? ` Try again in about ${Math.ceil(wait)} seconds.` : ' Try again shortly.';
    throw new AppError(429, `The AI service is busy or its free limit was reached.${hint}`, 'LLM_RATE_LIMIT');
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 300); // never contains our key
    logger.warn({ status: res.status, detail }, 'LLM returned an error');
    throw new AppError(502, `The AI service returned an error (${res.status})`, 'LLM_ERROR');
  }

  const data = await res.json();
  const choice = data.choices?.[0];
  return {
    text: choice?.message?.content ?? '',
    finishReason: choice?.finish_reason ?? null,
    usage: data.usage ?? null,
  };
}

const PROVIDERS = { groq: groqComplete };

export function generate(args) {
  const provider = PROVIDERS[env.LLM_PROVIDER];
  if (!provider) throw new AppError(503, 'Unknown LLM provider configured', 'LLM_NOT_CONFIGURED');
  return provider(args);
}