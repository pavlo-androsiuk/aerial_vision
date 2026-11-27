import { Platform } from 'react-native';
import type { AuthTokens } from '@vox/shared';
import { config } from './config';
import { secureStorage } from './secure-storage';

const TOKENS_KEY = 'vox.tokens';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

type Listener = (tokens: AuthTokens | null) => void;

/** Holds the session tokens in memory + secure storage and notifies the auth store. */
class TokenManager {
  private tokens: AuthTokens | null = null;
  private loaded = false;
  private listeners = new Set<Listener>();
  private refreshing: Promise<boolean> | null = null;

  async load(): Promise<AuthTokens | null> {
    if (!this.loaded) {
      const raw = await secureStorage.get(TOKENS_KEY).catch(() => null);
      this.tokens = raw ? (JSON.parse(raw) as AuthTokens) : null;
      this.loaded = true;
    }
    return this.tokens;
  }

  get current(): AuthTokens | null {
    return this.tokens;
  }

  async set(tokens: AuthTokens | null): Promise<void> {
    this.tokens = tokens;
    this.loaded = true;
    if (tokens) await secureStorage.set(TOKENS_KEY, JSON.stringify(tokens));
    else await secureStorage.remove(TOKENS_KEY);
    this.listeners.forEach((l) => l(tokens));
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** Single-flight refresh so parallel 401s trigger one rotation only. */
  refresh(): Promise<boolean> {
    this.refreshing ??= (async () => {
      const t = this.tokens;
      if (!t) return false;
      try {
        const res = await fetch(`${config.apiUrl}/v1/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: t.refreshToken }),
        });
        if (res.status === 401 || res.status === 403) {
          await this.set(null);
          return false;
        }
        if (!res.ok) return false;
        await this.set((await res.json()) as AuthTokens);
        return true;
      } catch {
        return false;
      }
    })().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }
}

export const tokens = new TokenManager();

export interface RequestOptions {
  method?: string;
  body?: unknown;
  form?: FormData;
  auth?: boolean;
  signal?: AbortSignal;
}

export async function api<T = unknown>(path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  await tokens.load();
  const headers: Record<string, string> = { Accept: 'application/json' };
  const t = tokens.current;
  if (opts.auth !== false && t) headers.Authorization = `Bearer ${t.accessToken}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${config.apiUrl}/v1${path}`, {
      method: opts.method ?? (opts.body !== undefined || opts.form ? 'POST' : 'GET'),
      headers,
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      signal: opts.signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server');
  }
  if (res.status === 401 && !retried && opts.auth !== false && t) {
    if (await tokens.refresh()) return api<T>(path, opts, true);
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string; details?: unknown };
    throw new ApiError(res.status, body.code ?? (res.status === 429 ? 'RATE_LIMITED' : 'ERROR'), body.message ?? res.statusText, body.details);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Multipart upload of a local file (image/video/audio) picked on the device. */
export async function uploadFile<T>(path: string, file: { uri: string; name: string; type: string }, fields: Record<string, string> = {}): Promise<T> {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  if (Platform.OS === 'web') {
    const blob = await (await fetch(file.uri)).blob();
    form.append('file', blob, file.name);
  } else {
    // React Native's FormData accepts { uri, name, type } descriptors for files.
    form.append('file', { uri: file.uri, name: file.name, type: file.type } as unknown as Blob);
  }
  return api<T>(path, { form });
}
