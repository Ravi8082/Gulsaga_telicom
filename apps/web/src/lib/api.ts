// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api/v1').replace(
  /\/$/,
  '',
);

export const CSRF_COOKIE = 'vaani_csrf';
export const CSRF_HEADER = 'x-csrf-token';

interface RawError {
  error?: { message?: unknown; code?: unknown; details?: unknown };
}

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number,
    public readonly details?: Record<string, string[]>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function toApiError(response: Response, payload: RawError | null): ApiError {
  const error = payload && typeof payload === 'object' && 'error' in payload ? payload.error : null;
  const message =
    error && typeof error.message === 'string'
      ? error.message
      : response.status === 429
        ? 'Too many attempts. Try again in a moment.'
        : response.status === 401
          ? 'Your session has ended. Sign in again.'
          : 'Something went wrong. Try again.';
  const details =
    error && error.details && typeof error.details === 'object'
      ? (error.details as Record<string, string[]>)
      : undefined;
  return new ApiError(
    message,
    error && typeof error.code === 'string' ? error.code : 'INTERNAL',
    response.status,
    details,
  );
}

async function send<T>(
  method: string,
  path: string,
  body: unknown,
  options: { credentials?: RequestCredentials; csrf?: string | null } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.csrf) headers[CSRF_HEADER] = options.csrf;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: options.credentials ?? 'omit',
    });
  } catch {
    throw new ApiError(
      'We could not reach the server. Check your connection and try again.',
      'NETWORK',
      0,
    );
  }

  if (response.status === 204) return undefined as T;
  const payload = (await response.json().catch(() => null)) as (RawError | T) | null;
  if (!response.ok) throw toApiError(response, payload as RawError | null);
  return payload as T;
}

/** Unauthenticated public endpoints (demo request, contact, invitation accept).
 *  A visitor can still hold a valid session cookie, which makes the CSRF guard apply. */
export async function publicPost<T>(path: string, body: unknown): Promise<T> {
  return send<T>('POST', path, body, { credentials: 'include', csrf: readCsrfToken() });
}

export function readCsrfToken(): string | null {
  if (typeof document === 'undefined') return null;
  const entry = document.cookie.split('; ').find((item) => item.startsWith(`${CSRF_COOKIE}=`));
  if (!entry) return null;
  return decodeURIComponent(entry.slice(CSRF_COOKIE.length + 1));
}

let refreshing: Promise<boolean> | null = null;

async function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = send<unknown>('POST', '/auth/refresh', undefined, { credentials: 'include' })
      .then(() => true)
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

/** Cookie-authenticated call. Refreshes the access token once on a 401. */
export async function authRequest<T>(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  const csrf = readCsrfToken();
  try {
    return await send<T>(method, path, body, { credentials: 'include', csrf });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && !path.startsWith('/auth/')) {
      const renewed = await refreshSession();
      if (renewed) {
        return send<T>(method, path, body, { credentials: 'include', csrf: readCsrfToken() });
      }
    }
    throw error;
  }
}

export const authGet = <T>(path: string) => authRequest<T>('GET', path);
export const authPost = <T>(path: string, body?: unknown) => authRequest<T>('POST', path, body);
export const authPatch = <T>(path: string, body?: unknown) => authRequest<T>('PATCH', path, body);
export const authPut = <T>(path: string, body?: unknown) => authRequest<T>('PUT', path, body);
export const authDelete = <T>(path: string) => authRequest<T>('DELETE', path, undefined);

export interface DownloadedFile {
  blob: Blob;
  filename: string | null;
}

function filenameFrom(header: string | null): string | null {
  if (!header) return null;
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header);
  const raw = match?.[1]?.trim();
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Binary download with the same cookie session and one-time refresh as authRequest. */
async function download(path: string, allowRefresh = true): Promise<DownloadedFile> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { method: 'GET', credentials: 'include' });
  } catch {
    throw new ApiError(
      'We could not reach the server. Check your connection and try again.',
      'NETWORK',
      0,
    );
  }

  if (response.status === 401 && allowRefresh && !path.startsWith('/auth/')) {
    if (await refreshSession()) return download(path, false);
  }

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as RawError | null;
    throw toApiError(response, payload);
  }

  return {
    blob: await response.blob(),
    filename: filenameFrom(response.headers.get('content-disposition')),
  };
}

export const authDownload = (path: string) => download(path);
