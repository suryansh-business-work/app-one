import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Writes a file completely or not at all: first beside it, flushed to the disk, then moved over it. A crash or a power cut
 * leaves the old file or the new one, never half of one. Only this person's account may read it.
 */
export function writeSafely(path: string, data: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const part = `${path}.part`;
  writeFileSync(part, data, { mode: 0o600, flush: true });
  renameSync(part, path);
}

/** A small JSON file that is read once and written with every change. A damaged one counts as missing. */
export class JsonFile<T extends object> {
  #path: string;
  #value: T;

  constructor(path: string, fallback: T) {
    this.#path = path;
    this.#value = { ...fallback, ...readJson<Partial<T>>(path) };
  }

  get value(): Readonly<T> {
    return this.#value;
  }

  set(change: Partial<T>): void {
    this.#value = { ...this.#value, ...change };
    tryWrite(this.#path, JSON.stringify(this.#value));
  }
}

/** A full disk must not stop the app: the value stays in memory and the next change is written again. */
export function tryWrite(path: string, data: string | Uint8Array): boolean {
  try {
    writeSafely(path, data);
    return true;
  } catch {
    return false;
  }
}

export function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as T;
  } catch {
    return null;
  }
}

export const removeFile = (path: string): void => rmSync(path, { recursive: true, force: true });
