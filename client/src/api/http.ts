/** Base path of the REST API. In development Vite proxies it to the server. */
export const API_BASE = '/api/v1';

/** Error for a non-2xx response. The body is kept because some endpoints (health) return data with errors. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
    /** From the `Retry-After` header. */
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(`API request failed with status ${status}`);
    this.name = 'ApiError';
  }
}

/** True for a hidden or missing resource. An id that is not a UUID is a 400. */
export function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 400);
}

function parseRetryAfter(header: string | null): number | null {
  const seconds = Number(header);
  return header && Number.isInteger(seconds) && seconds >= 0 ? seconds : null;
}

/**
 * The single HTTP client of the app. Sends cookies (the session lives in an httpOnly cookie)
 * and never stores tokens in the browser.
 */
async function request(path: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      ...(init.body && { 'Content-Type': 'application/json' }),
    },
  });

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new ApiError(response.status, data, parseRetryAfter(response.headers.get('Retry-After')));
  }
  return data;
}

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  // The server is the source of truth for the contract (types from @leakguard/shared);
  // runtime validation of every response would duplicate the server DTOs.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return (await request(path, { method: 'GET', signal })) as T;
}

export async function apiPut<T>(path: string, body: unknown): Promise<T> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return (await request(path, { method: 'PUT', body: JSON.stringify(body) })) as T;
}

export async function apiDelete(path: string): Promise<void> {
  await request(path, { method: 'DELETE' });
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const json = body === undefined ? undefined : JSON.stringify(body);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return (await request(path, { method: 'POST', body: json })) as T;
}
