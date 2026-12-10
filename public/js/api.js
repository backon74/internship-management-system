// Thin client for the Express API. Every call is timed and published to the request inspector,
// so the demonstration shows exactly which endpoint, status code and response each action produced.

const KEY = 'ims.session';
const listeners = new Set();
export const calls = [];

export class ApiError extends Error {
  constructor(status, message, details) { super(message); this.status = status; this.details = details; }
}

// The JWT lives in sessionStorage: it is cleared when the tab closes and is never sent to other origins.
export const session = {
  get() { try { return JSON.parse(sessionStorage.getItem(KEY)); } catch { return null; } },
  set(s) { sessionStorage.setItem(KEY, JSON.stringify(s)); },
  clear() { sessionStorage.removeItem(KEY); }
};

export const onCall = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

// Low-level request: never throws for HTTP errors, returns { status, data, ms }.
export async function request(method, path, body) {
  const s = session.get();
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (s && s.token) headers.Authorization = `Bearer ${s.token}`;

  const t0 = performance.now();
  let res; let data = null;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    data = await res.json().catch(() => null);
  } catch {
    res = { status: 0 };
    data = { error: 'The API is not reachable. Is the server running?' };
  }
  const entry = { id: calls.length + 1, method, path, status: res.status, ms: Math.round(performance.now() - t0), body, data, at: new Date() };
  calls.unshift(entry);
  if (calls.length > 60) calls.pop();
  listeners.forEach((fn) => fn(entry));

  if (res.status === 401 && s && s.token && !path.startsWith('/auth/')) onUnauthorized();
  return { status: res.status, data, ms: entry.ms };
}

// High-level request: throws ApiError for anything that is not 2xx.
async function call(method, path, body) {
  let { status, data } = await request(method, path, body);
  // 503 = the database is electing a new primary. Reading again is always safe, so try for a few seconds.
  for (let i = 0; status === 503 && method === 'GET' && i < 4; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    ({ status, data } = await request(method, path, body));
  }
  if (status < 200 || status >= 300) {
    throw new ApiError(status, (data && data.error) || `Request failed (${status}).`, data && data.details);
  }
  return data;
}

export const api = {
  get: (p) => call('GET', p),
  post: (p, b = {}) => call('POST', p, b),
  patch: (p, b = {}) => call('PATCH', p, b),
  del: (p) => call('DELETE', p)
};

// Builds a query string from an object, skipping empty values.
export const qs = (o) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') p.set(k, v); });
  const s = p.toString();
  return s ? `?${s}` : '';
};
