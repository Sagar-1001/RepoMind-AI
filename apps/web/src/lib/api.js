export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000';

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// One place for every API call: sends the session cookie and turns failures into ApiError
export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      credentials: 'include', // sends the httpOnly session cookie
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Is the API running?');
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);

  if (!res.ok) {
    // express-rate-limit answers 429 with plain text, so there may be no JSON body
    const fallback = res.status === 429 ? 'Too many requests. Please wait a minute and try again.' : `Request failed (${res.status})`;
    throw new ApiError(res.status, data?.error?.code ?? 'ERROR', data?.error?.message ?? fallback);
  }
  return data;
}