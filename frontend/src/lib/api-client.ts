import { ENV } from '@/config/env';

export type FieldErrors = Record<string, string[]>;

export class ApiError extends Error {
  status: number;
  error: string;
  errors: FieldErrors;
  /** The API's stable machine code (e.g. `selection_changed`), when the response carries one. */
  code?: string;
  /** The whole parsed response body, for endpoint-specific details beside the envelope (e.g. `blocked_teams`). */
  body: Record<string, unknown>;

  constructor(
    status: number,
    error: string,
    errors: FieldErrors = {},
    code?: string,
    body: Record<string, unknown> = {},
  ) {
    super(error);
    this.name = 'ApiError';
    this.status = status;
    this.error = error;
    this.errors = errors;
    this.code = code;
    this.body = body;
  }
}

export interface ApiInit extends Omit<RequestInit, 'body'> {
  body?: BodyInit | null;
  /** JSON-serialised request body; sets Content-Type. */
  json?: unknown;
  /** Do not call the unauthorized handler on a 401 (e.g. the /me probe). */
  skipUnauthorized?: boolean;
}

let unauthorizedHandler: () => void = () => {};

export function setUnauthorizedHandler(fn: () => void) {
  unauthorizedHandler = fn;
}

let csrfToken: string | null = null;
let csrfRequest: Promise<string> | null = null;
// Bumped on every clear so a response that was in flight cannot repopulate the cache.
let csrfGeneration = 0;

export function clearCsrfToken() {
  csrfGeneration += 1;
  csrfToken = null;
  csrfRequest = null;
}

function getCsrfToken(): Promise<string> {
  if (csrfToken) return Promise.resolve(csrfToken);
  if (csrfRequest) return csrfRequest;

  const generation = csrfGeneration;
  const request: Promise<string> = apiFetch<{ token: string }>('/csrf', {
    skipUnauthorized: true,
  })
    .then(({ token }) => {
      if (generation === csrfGeneration) csrfToken = token;
      return token;
    })
    .finally(() => {
      if (csrfRequest === request) csrfRequest = null;
    });
  csrfRequest = request;
  return request;
}

async function toApiError(response: Response): Promise<ApiError> {
  const parsed = await response.json().catch(() => ({}));
  // A JSON body that is not an object (null, a list) carries no envelope.
  const body = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  return new ApiError(
    response.status,
    body.error || `HTTP ${response.status}`,
    body.errors || {},
    typeof body.code === 'string' ? body.code : undefined,
    body,
  );
}

export async function apiFetch<T>(
  path: string,
  { json, skipUnauthorized, headers: initHeaders, body, ...init }: ApiInit = {},
): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const mutating = method !== 'GET' && method !== 'HEAD';
  const headers = new Headers(initHeaders);
  headers.set('Accept', 'application/json');
  if (json !== undefined) headers.set('Content-Type', 'application/json');

  for (let retried = false; ; retried = true) {
    if (mutating) headers.set('X-CSRF-Token', await getCsrfToken());

    const response = await fetch(`${ENV.API_URL}${path}`, {
      ...init,
      method,
      headers,
      body: json !== undefined ? JSON.stringify(json) : body,
      credentials: 'same-origin',
    });

    if (response.ok) {
      // 204 (and any other empty body, e.g. 202) resolves to undefined.
      const text = response.status === 204 ? '' : await response.text();
      return (text ? JSON.parse(text) : undefined) as T;
    }

    const error = await toApiError(response);
    if (mutating && !retried && error.status === 422 && error.error === 'invalid_csrf') {
      clearCsrfToken();
      continue;
    }
    if (error.status === 401 && !skipUnauthorized) unauthorizedHandler();
    throw error;
  }
}
