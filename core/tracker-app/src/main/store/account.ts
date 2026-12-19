import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Org, Person } from '../../shared/api.ts';
import { DAY } from '../../shared/time.ts';
import { readJson, removeFile, tryWrite } from './files.ts';

/** The system's key store. */
export type Vault = {
  /** False when the system has none: then nothing secret is written to the disk. */
  available: () => boolean;
  seal: (secret: string) => string;
  open: (sealed: string) => string;
};

export type Who = { person: Person; org: Org; portalUrl: string };
type Saved = Who & { sealed: string };

/** Time that was not sent stays this long after a sign-out, for the same person in the same organization. */
const KEEP_MS = 7 * DAY;

/** Who is signed in, and the device token: sealed by the system's key store on the disk, or in memory only. */
export class Account {
  #file: string;
  #vault: Vault;
  #token: string | null = null;
  #who: Who | null = null;

  constructor(dir: string, vault: Vault) {
    this.#file = join(dir, 'account.json');
    this.#vault = vault;
    const saved = readJson<Saved>(this.#file);
    if (!saved) return;
    try {
      const { sealed, ...who } = saved;
      this.#token = vault.open(sealed);
      this.#who = who;
    } catch {
      // Sealed for another system account, or the key store was reset: sign in again.
      this.forget();
    }
  }

  get token(): string | null {
    return this.#token;
  }

  get who(): Who | null {
    return this.#who;
  }

  connect(token: string, who: Who): void {
    this.#token = token;
    this.#keep(who);
  }

  /** The name, the time zone or the organization's link changed on the server. */
  update(who: Partial<Who>): void {
    if (this.#who && Object.entries(who).some(([key, value]) => JSON.stringify(value) !== JSON.stringify(this.#who![key as keyof Who]))) this.#keep({ ...this.#who, ...who });
  }

  forget(): void {
    this.#token = null;
    this.#who = null;
    removeFile(this.#file);
  }

  #keep(who: Who): void {
    this.#who = who;
    if (this.#vault.available()) tryWrite(this.#file, JSON.stringify({ ...who, sealed: this.#vault.seal(this.#token!) } satisfies Saved));
  }
}

/** The folder of what one person still has to send to one organization. Its name tells nobody who that is. */
export const queueDir = (root: string, { person, org }: Pick<Who, 'person' | 'org'>): string =>
  join(root, createHash('sha256').update(`${org.slug}\n${person.email.toLowerCase()}`).digest('hex').slice(0, 24));

/** Remembers since when a queue has no owner. */
export const park = (dir: string, now: number): boolean => tryWrite(join(dir, 'owner.json'), JSON.stringify({ partedAt: now }));

export const unpark = (dir: string): void => removeFile(join(dir, 'owner.json'));

/** Deletes the queues nobody came back for. */
export function dropOldQueues(root: string, now: number): void {
  let names: string[] = [];
  try {
    names = readdirSync(root);
  } catch {
    // No queue yet.
  }
  for (const name of names) {
    const parted = readJson<{ partedAt: number }>(join(root, name, 'owner.json'));
    if (parted && now - parted.partedAt > KEEP_MS) removeFile(join(root, name));
  }
}
