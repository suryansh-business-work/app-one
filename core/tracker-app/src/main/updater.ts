import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { UpdateAnswer } from '../shared/api.ts';
import type { UpdateState } from '../shared/state.ts';
import type { DeviceApi } from './api/device.ts';
import { ApiError, failureOf } from './api/errors.ts';
import type { Fetch } from './api/http.ts';
import { removeFile } from './store/files.ts';
import { reasonOf, type Log } from './store/log.ts';

const EVERY_MS = 6 * 60 * 60_000;

export type UpdaterDeps = {
  dir: string; api: DeviceApi; fetch: Fetch; now: () => number; log: Log;
  target: { platform: string; arch: string; version: string };
  openInstaller: (path: string) => Promise<void>;
  /** The person lets the app download by itself. */
  auto: () => boolean;
  onChange: () => void;
};

type File = NonNullable<UpdateAnswer['file']>;

/** Looks for a newer version, downloads it when the person wants it or always wants it, and opens it only when its checksum fits. */
export class Updater {
  #deps: UpdaterDeps;
  #file: File | null = null;
  #nextAt = 0;
  state: UpdateState = { status: 'none', version: null, notes: '', required: false, progress: 0, inApp: false, checkedAt: null };
  downloadsUrl = '';

  constructor(deps: UpdaterDeps) {
    this.#deps = deps;
    // Left over from the last update.
    removeFile(deps.dir);
  }

  shift(ms: number): void {
    this.#nextAt += ms;
  }

  async tick(): Promise<void> {
    if (this.state.status === 'downloading' || this.state.status === 'ready') return;
    if (this.#deps.now() >= this.#nextAt) await this.check().catch(() => {});
    if (this.state.status === 'available' && this.#deps.auto()) await this.download().catch(() => {});
  }

  /** The heartbeat knows of something: look at the next tick. */
  soon(): void {
    this.#nextAt = 0;
  }

  async check(): Promise<void> {
    const { api, now, target, log } = this.#deps;
    this.#nextAt = now() + EVERY_MS;
    this.#set({ status: 'checking' });
    try {
      const { available, required, version, notes, file, downloadsUrl } = await api.update(target.platform, target.arch, target.version);
      this.#file = file;
      this.downloadsUrl = downloadsUrl;
      const inApp = Boolean(file?.sha256 && file.url.startsWith('https://'));
      this.#set({ status: available ? 'available' : 'none', version, notes: notes ?? '', required, inApp, checkedAt: now() });
    } catch (error) {
      log('update.check-failed', { reason: reasonOf(error) });
      this.#set({ status: 'none' });
      throw error;
    }
  }

  async download(): Promise<void> {
    const file = this.#file;
    if (!file || !this.state.inApp || this.state.status === 'downloading') return;
    this.#set({ status: 'downloading', progress: 0 });
    try {
      await this.#fetch(file);
      await this.#verify(file);
      this.#set({ status: 'ready', progress: 100 });
    } catch (error) {
      this.#failed(error);
      throw error;
    }
  }

  /** Checks the file once more right before it is opened: it lay on the disk in the meantime. */
  async install(): Promise<boolean> {
    if (!this.#file || this.state.status !== 'ready') return false;
    try {
      await this.#verify(this.#file);
      await this.#deps.openInstaller(this.#path(this.#file));
      return true;
    } catch (error) {
      this.#failed(error);
      throw error;
    }
  }

  #failed(error: unknown): void {
    this.#deps.log('update.failed', { reason: failureOf(error).code });
    removeFile(this.#deps.dir);
    this.#set({ status: 'failed', progress: 0 });
  }

  /** Only the last part of the name the server gives, without anything that could lead out of the folder. */
  #path = ({ name }: File) => join(this.#deps.dir, basename(name).replace(/[^\w.+-]/g, '_'));

  async #fetch(file: File): Promise<void> {
    const response = await this.#deps.fetch(file.url, { credentials: 'omit' }).catch(() => null);
    if (!response?.ok || !response.body) throw new ApiError(0, 'download');
    mkdirSync(this.#deps.dir, { recursive: true });
    let done = 0;
    const count = new Transform({
      transform: (chunk: Buffer, _, next) => {
        done += chunk.length;
        const progress = Math.min(99, Math.floor((done / file.size) * 100));
        if (progress !== this.state.progress) this.#set({ progress });
        next(done > file.size ? new ApiError(0, 'checksum') : null, chunk);
      },
    });
    await pipeline(Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]), count, createWriteStream(this.#path(file)))
      .catch((error: unknown) => { throw error instanceof ApiError ? error : new ApiError(0, 'download'); });
  }

  async #verify(file: File): Promise<void> {
    const hash = createHash('sha256');
    await pipeline(createReadStream(this.#path(file)), hash);
    if (hash.digest('hex') !== file.sha256.toLowerCase()) throw new ApiError(0, 'checksum');
  }

  #set(change: Partial<UpdateState>): void {
    this.state = { ...this.state, ...change };
    this.#deps.onChange();
  }
}
