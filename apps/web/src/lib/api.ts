'use client';
import { useCallback, useEffect, useState } from 'react';

export class ApiError extends Error {
  constructor(public status: number, message: string, public issues?: { path: string; message: string }[]) { super(message); }
}

type ErrorBody = { message?: string | string[]; issues?: { path: string; message: string }[] };

/** JSON fetch against the same-origin /api proxy (session cookie is sent automatically). */
export async function api<T = unknown>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(`/api${path}`, {
    credentials: 'same-origin', ...rest,
    headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...(rest.headers ?? {}) },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const data: unknown = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    const b = (data ?? {}) as ErrorBody;
    const msg = b.issues?.length ? b.issues.map((i) => `${i.path ? i.path + ': ' : ''}${i.message}`).join('; ') : b.message ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, Array.isArray(msg) ? msg.join('; ') : msg, b.issues);
  }
  return data as T;
}

interface State<T> { key: string | null; data?: T; error?: ApiError }

/** Load data for `path` (null skips). State changes only when a response arrives, never synchronously in the effect. */
export function useApi<T = unknown>(path: string | null) {
  const [nonce, setNonce] = useState(0);
  const key = path === null ? null : `${path}#${nonce}`;
  const [state, setState] = useState<State<T>>({ key: null });
  useEffect(() => {
    if (path === null) return;
    let live = true;
    api<T>(path).then((data) => { if (live) setState({ key, data }); }, (error: ApiError) => { if (live) setState((s) => ({ key, data: s.data, error })); });
    return () => { live = false; };
  }, [path, key]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const setData = useCallback((data: T | undefined) => setState((s) => ({ ...s, data })), []);
  return { data: state.data, error: state.error, loading: path !== null && state.key !== key, reload, setData };
}
