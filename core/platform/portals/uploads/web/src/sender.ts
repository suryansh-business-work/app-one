/**
 * Sends a file in parts, so a large one survives a weak connection: a part that fails is sent again, and the server
 * only keeps the file once every part is there. One that failed on a bad connection goes on later from the parts the
 * server has. Used by signed-in people and, with a key, through an upload link.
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
/** What a failed upload remembers, so that sending the same file again goes on instead of starting over. */
export type Kept = { started?: Started; file?: Blob; about?: string; /** Tells the server nobody comes back for it. */ forget?: () => void };
export type SendOptions = { kept?: Kept; onProgress?: (done: number) => void; signal?: AbortSignal; wait?: (ms: number) => Promise<void> };

const TRIES = 4;
const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });
/** Worth another try: no answer at all, or an answer that says "not now". */
const passing = (error: unknown) => !(error instanceof ApiError) || error.status >= 500 || error.status === 429 || error.status === 409;

async function call<T>(path: string, init: RequestInit): Promise<T> {
  const response = await fetch(path, { credentials: 'same-origin', ...init, headers: { 'x-portal-request': '1', ...init.headers } });
  const body = (await response.json().catch(() => null)) as { error?: string; fields?: Record<string, string> } | null;
  if (!response.ok) throw new ApiError(response.status, body?.error ?? `The server answered ${response.status}.`, body?.fields, body);
  return body as T;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

const keyOf = (started: Started): Record<string, string> => (started.key ? { 'x-upload-key': started.key } : {});

/** The upload `kept` remembers and the parts it still misses; null when it is another file, or the server forgot it. */
async function goOn(kept: Kept, file: Blob, to: SendTo, signal?: AbortSignal): Promise<{ started: Started; missing: number[] } | null> {
  const { started } = kept;
  if (!started) return null;
  if (kept.file !== file || kept.about !== JSON.stringify(to.about)) {
    kept.forget!();
    return null;
  }
  try {
    const { missing } = await call<{ missing: number[] }>(to.at(started.id), { headers: keyOf(started), signal });
    return { started, missing };
  } catch (error) {
    if (passing(error)) throw error;
    kept.started = undefined;
    return null;
  }
}

async function start(to: SendTo, signal?: AbortSignal) {
  const started = await call<Started>(to.start, { ...json(to.about), signal });
  return { started, missing: Array.from({ length: started.parts }, (_, n) => n) };
}

/**
 * Sends `file` and answers what the server made of it. After a failure the server is told to forget it, unless `kept`
 * is given and another try may work: then `kept` remembers it.
 */
export async function send<T>(file: Blob, to: SendTo, { kept, onProgress, signal, wait = sleep }: SendOptions = {}): Promise<T> {
  const { started, missing } = (kept && await goOn(kept, file, to, signal)) ?? await start(to, signal);
  const at = to.at(started.id);
  const key = keyOf(started);
  const forget = () => {
    if (kept) Object.assign(kept, { started: undefined, forget: undefined });
    // Best effort: the server forgets unfinished uploads after a day anyway.
    void call(at, { method: 'DELETE', headers: key }).catch(() => null);
  };
  if (kept) Object.assign(kept, { started, file, about: JSON.stringify(to.about), forget });
  /** A call that is made again when it fails for a moment. */
  const insist = async <A,>(path: string, init: RequestInit): Promise<A> => {
    for (let tried = 1; ; tried += 1) {
      try {
        return await call<A>(`${at}${path}`, { ...init, signal });
      } catch (error) {
        if (signal?.aborted || tried === TRIES || !passing(error)) throw error;
        await wait(500 * 2 ** tried);
      }
    }
  };
  try {
    for (const [i, n] of missing.entries()) {
      const body = file.slice(n * started.partSize, (n + 1) * started.partSize);
      await insist(`/parts/${n}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream', ...key }, body });
      onProgress?.((started.parts - missing.length + i + 1) / started.parts);
    }
    return await insist<T>('/finish', { method: 'POST', headers: key });
  } catch (error) {
    if (!kept || !passing(error)) forget();
    throw error;
  }
}

/** Into the library of `org`. */
export const toLibrary = (org: string, about: { name: string; size: number; folder?: string | null; visibility?: string; replace?: string; edit?: boolean }): SendTo =>
  ({ start: libraryApi(org, '/uploads'), about, at: (id) => libraryApi(org, `/uploads/${id}`) });

/** Through an upload link. */
export const throughLink = (about: { token: string; name: string; size: number; senderName: string; senderEmail: string }): SendTo =>
  ({ start: '/api/u/start', about, at: (id) => `/api/u/${id}` });
