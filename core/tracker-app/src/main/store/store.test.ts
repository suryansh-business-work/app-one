import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/errors.ts';
import { temp } from '../test/temp.ts';
import { Account, dropOldQueues, park, queueDir, unpark, type Vault } from './account.ts';
import { JsonFile, readJson, tryWrite } from './files.ts';
import { fileLog, reasonOf } from './log.ts';

const DAY = 86_400_000;

describe('files', () => {
  it('writes whole files and reads damaged ones as missing', () => {
    const dir = temp();
    const path = join(dir, 'deep/er/a.json');
    const file = new JsonFile<{ a: number; b: string }>(path, { a: 1, b: 'x' });
    expect(file.value).toEqual({ a: 1, b: 'x' });
    file.set({ a: 2 });
    expect(new JsonFile(path, { a: 0, b: '', c: 3 }).value).toEqual({ a: 2, b: 'x', c: 3 });
    expect(existsSync(`${path}.part`)).toBe(false);
    writeFileSync(path, '{"a":');
    expect(readJson(path)).toBeNull();
  });

  it('goes on when the disk refuses', () => {
    const dir = temp();
    writeFileSync(join(dir, 'file'), '');
    expect(tryWrite(join(dir, 'file/below.json'), 'x')).toBe(false);
    const file = new JsonFile(join(dir, 'file/below.json'), { a: 1 });
    file.set({ a: 2 });
    expect(file.value).toEqual({ a: 2 });
  });
});

describe('the log', () => {
  it('holds codes and numbers, and neither a token nor an address', () => {
    const path = join(temp(), 'logs/app.log');
    const log = fileLog(path, () => 0);
    log('started');
    log('odd', { what: 'Bearer dtk_abcdef for ana@acme.example', n: 3, on: true, none: null });
    const lines = readFileSync(path, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as object);
    expect(lines).toEqual([{ at: '1970-01-01T00:00:00.000Z', event: 'started' }, { at: '1970-01-01T00:00:00.000Z', event: 'odd', what: 'Bearer [token] for [email]', n: 3, on: true, none: null }]);
  });

  it('starts a new file when one is large, keeps the one before, and never fails', () => {
    const dir = temp();
    const path = join(dir, 'app.log');
    writeFileSync(path, 'x'.repeat(1_000_001));
    fileLog(path, Date.now)('next');
    expect(readFileSync(`${path}.old`, 'utf8')).toHaveLength(1_000_001);
    expect(readFileSync(path, 'utf8')).toContain('next');
    writeFileSync(join(dir, 'file'), '');
    expect(() => fileLog(join(dir, 'file/app.log'), Date.now)('lost')).not.toThrow();
  });

  it('names an error by its code or kind, never by its text', () => {
    expect(reasonOf(new ApiError(403, 'consent', 'long words'))).toBe('consent');
    expect(reasonOf(Object.assign(new Error('C:/Users/ana/file'), { code: 'ENOSPC' }))).toBe('ENOSPC');
    expect(reasonOf(Object.assign(new Error('text'), { code: 5 }))).toBe('Error');
    expect(reasonOf(new TypeError('text'))).toBe('TypeError');
    for (const value of ['text', null, {}]) expect(reasonOf(value)).toBe('unknown');
  });
});

const vault = (available = true): Vault => ({ available: () => available, seal: (secret) => Buffer.from(secret).toString('base64'), open: (sealed) => Buffer.from(sealed, 'base64').toString() });
const who = { person: { email: 'Ana@acme.example', name: 'Ana', timeZone: 'UTC' }, org: { slug: 'acme', name: 'Acme', login: 'acme' }, portalUrl: 'https://tracker.dashapp.cloud/o/acme' };

describe('the account', () => {
  it('keeps the token sealed and finds it again', () => {
    const dir = temp();
    const account = new Account(dir, vault());
    expect([account.token, account.who]).toEqual([null, null]);
    account.connect('dtk_secret', who);
    expect(readFileSync(join(dir, 'account.json'), 'utf8')).not.toContain('dtk_secret');
    const again = new Account(dir, vault());
    expect([again.token, again.who]).toEqual(['dtk_secret', who]);
  });

  it('keeps the token in memory only when the system has no key store', () => {
    const dir = temp();
    const account = new Account(dir, vault(false));
    account.connect('dtk_secret', who);
    expect(account.token).toBe('dtk_secret');
    expect(existsSync(join(dir, 'account.json'))).toBe(false);
    expect(new Account(dir, vault(false)).token).toBeNull();
  });

  it('asks to sign in again when the key store cannot open it any more', () => {
    const dir = temp();
    new Account(dir, vault()).connect('dtk_secret', who);
    const account = new Account(dir, { ...vault(), open: () => { throw new Error('other user'); } });
    expect([account.token, account.who]).toEqual([null, null]);
    expect(existsSync(join(dir, 'account.json'))).toBe(false);
  });

  it('writes only what changed on the server', () => {
    const seal = vi.fn(vault().seal);
    const account = new Account(temp(), { ...vault(), seal });
    account.update({ person: who.person });
    account.connect('t', who);
    account.update({ person: { ...who.person }, org: { ...who.org } });
    expect(seal).toHaveBeenCalledTimes(1);
    account.update({ org: { ...who.org, name: 'Acme Ltd' } });
    expect(account.who).toEqual({ ...who, org: { ...who.org, name: 'Acme Ltd' } });
    expect(seal).toHaveBeenCalledTimes(2);
    account.forget();
    expect(account.token).toBeNull();
  });
});

describe('the queues of people who left', () => {
  it('belong to one person in one organization, without saying who', () => {
    const mine = queueDir('root', who);
    expect(mine).toBe(queueDir('root', { ...who, person: { ...who.person, email: 'ana@ACME.example' } }));
    expect(mine).not.toBe(queueDir('root', { ...who, org: { ...who.org, slug: 'other' } }));
    expect(mine).not.toMatch(/ana|acme/i);
  });

  it('are deleted after seven days, unless the person came back', () => {
    const root = join(temp(), 'queue');
    dropOldQueues(root, 0);
    for (const name of ['old', 'young', 'back', 'mine']) mkdirSync(join(root, name), { recursive: true });
    park(join(root, 'old'), 0);
    park(join(root, 'young'), DAY);
    park(join(root, 'back'), 0);
    unpark(join(root, 'back'));
    dropOldQueues(root, 7 * DAY + 1);
    expect(['old', 'young', 'back', 'mine'].map((name) => existsSync(join(root, name)))).toEqual([false, true, true, true]);
  });
});
