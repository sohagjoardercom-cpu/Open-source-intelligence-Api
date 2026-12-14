// In-memory session token store (never written to localStorage or sessionStorage)
let sessionBearerToken: string | null = null;

export function setSessionToken(token: string | null) {
  sessionBearerToken = token;
}

export function hasSessionToken(): boolean {
  return Boolean(sessionBearerToken);
}

export async function apiRequest<T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (sessionBearerToken) {
    headers.Authorization = `Bearer ${sessionBearerToken}`;
  }

  const res = await fetch(path, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      typeof data.error === 'string' ? data.error : `Request failed with HTTP ${res.status}.`;
    const err = new Error(message) as Error & { code?: string; status?: number };
    err.code = typeof data.code === 'string' ? data.code : undefined;
    err.status = res.status;
    throw err;
  }

  return data as T;
}
