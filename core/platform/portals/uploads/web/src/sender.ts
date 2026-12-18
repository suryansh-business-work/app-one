/**
 * Sends a file in parts, so a large one survives a weak connection: a part that fails is sent again, and the server
 * only keeps the file once every part is there. Used by signed-in people and, with a key, through an upload link.
 */
import { ApiError } from '@dashapp/platform-ui';
import { libraryApi } from './api.ts';

export type Started = { id: string; partSize: number; parts: number; key?: string };
export type SendTo = {
  /** Where an upload is started, and what is said about the file. */
  start: string;
  about: Record<string, unknown>;
  /** The started upload's own path ("/api/u/<id>"). */
  at: (id: string) => string;
};
export type SendOptions = { onProgress?: (done: number) => void; signal?: AbortSignal; wait?: (ms: number) => Promise<void> };

const TRIES = 4;
const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
/** Worth another try: no answer at all, or an answer that says "not now". */
const passing = (error: unknown) => !(error instanceof ApiError) || error.status >= 500 || error.status === 429;

async function call<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'same-origin', ...init, headers: { 'x-portal-request': '1', ...init.headers } });
  const body = (await response.json().catch(() => null)) as { error?: string; fields?: Record<string, string> } | null;
  if (!response.ok) throw new ApiError(response.status, body?.error ?? `The server answered ${response.status}.`, body?.fields, body);
  return body as T;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/** Sends `file` and answers what the server made of it. A failure after the start tells the server to forget it. */
export async function send<T>(file: Blob, to: SendTo, { onProgress, signal, wait = sleep }: SendOptions = {}): Promise<T> {
  const started = await call<Started>(to.start, { ...json(to.about), signal });
  const at = to.at(started.id);
  const key: Record<string, string> = started.key ? { 'x-upload-key': started.key } : {};
  const sendPart = async (n: number) => {
    const body = file.slice(n * started.partSize, (n + 1) * started.partSize);
    for (let tried = 1; ; tried += 1) {
      try {
        return await call(`${at}/parts/${n}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream', ...key }, body, signal });
      } catch (error) {
        if (signal?.aborted || tried === TRIES || !passing(error)) throw error;
        await wait(500 * 2 ** tried);
      }
    }
  };
  try {
    for (let n = 0; n < started.parts; n += 1) {
      await sendPart(n);
      onProgress?.((n + 1) / started.parts);
    }
    return await call<T>(`${at}/finish`, { method: 'POST', headers: key, signal });
  } catch (error) {
    // Best effort: the server forgets unfinished uploads after a day anyway.
    void call(at, { method: 'DELETE', headers: key }).catch(() => null);
    throw error;
  }
}

/** Into the library of `org`. */
export const toLibrary = (org: string, about: { name: string; size: number; folder?: string | null; visibility?: string; replace?: string; edit?: boolean }): SendTo =>
  ({ start: libraryApi(org, '/uploads'), about, at: (id) => libraryApi(org, `/uploads/${id}`) });

/** Through an upload link. */
export const throughLink = (about: { token: string; name: string; size: number; senderName: string; senderEmail: string }): SendTo =>
  ({ start: '/api/u/start', about, at: (id) => `/api/u/${id}` });
