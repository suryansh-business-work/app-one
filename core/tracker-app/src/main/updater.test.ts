import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { UpdateAnswer } from '../shared/api.ts';
import type { DeviceApi } from './api/device.ts';
import { ApiError } from './api/errors.ts';
import type { Fetch } from './api/http.ts';
import { temp } from './test/temp.ts';
import { Updater } from './updater.ts';

const HOUR = 3_600_000;
const BYTES = new Uint8Array(1000).fill(7);
const file = { name: '../DashApp Tracker-1.5.0.exe', url: 'https://downloads.test/a.exe', size: BYTES.length, sha256: createHash('sha256').update(BYTES).digest('hex').toUpperCase(), arch: 'x64' };
const answer: UpdateAnswer = { available: true, required: false, version: '1.5.0', minimumVersion: null, notes: 'Faster.', publishedAt: 1, file, downloadsUrl: 'https://tracker.test/downloads' };

function setup(change: Partial<UpdateAnswer> = {}) {
  const at = { now: 0 };
  const dir = join(temp(), 'updates');
  const update = vi.fn<DeviceApi['update']>(async () => ({ ...answer, ...change }));
  const fetch = vi.fn<Fetch>(async () => new Response(new ReadableStream({
    start: (controller) => {
      for (const part of [BYTES.slice(0, 1), BYTES.slice(1, 400), BYTES.slice(400)]) controller.enqueue(part);
      controller.close();
    },
  })));
  const openInstaller = vi.fn(async (_path: string) => {});
  const onChange = vi.fn();
  const auto = vi.fn(() => false);
  const updater = new Updater({ dir, api: { update } as unknown as DeviceApi, fetch, now: () => at.now, log: vi.fn(), target: { platform: 'win32', arch: 'x64', version: '1.0.0' }, openInstaller, onChange, auto });
  return { at, dir, update, fetch, openInstaller, updater, onChange, auto };
}

describe('Updater', () => {
  it('looks at the start, every six hours, and when the server knows of something', async () => {
    const { at, update, updater } = setup();
    await updater.tick();
    expect(update).toHaveBeenCalledWith('win32', 'x64', '1.0.0');
    expect(updater.state).toEqual({ status: 'available', version: '1.5.0', notes: 'Faster.', required: false, progress: 0, inApp: true, checkedAt: 0 });
    at.now += 6 * HOUR - 1;
    await updater.tick();
    expect(update).toHaveBeenCalledTimes(1);
    updater.shift(1000);
    at.now += 1000;
    await updater.tick();
    expect(update).toHaveBeenCalledTimes(1);
    at.now += 1;
    await updater.tick();
    updater.soon();
    await updater.tick();
    expect(update).toHaveBeenCalledTimes(3);
  });

  it('has nothing to offer when there is nothing, and stays calm without a network', async () => {
    const { updater, update } = setup({ available: false, file: null, notes: null, version: null });
    await updater.check();
    expect(updater.state).toMatchObject({ status: 'none', notes: '', inApp: false, checkedAt: 0 });
    await updater.download();
    await expect(updater.install()).resolves.toBe(false);
    update.mockRejectedValue(new ApiError(0, 'offline'));
    updater.soon();
    await updater.tick();
    await expect(updater.check()).rejects.toThrow(ApiError);
    expect(updater.state.status).toBe('none');
  });

  it.each([{ ...file, sha256: '' }, { ...file, url: 'http://downloads.test/a.exe' }])('does not fetch a file it cannot check: %j', async (other) => {
    const { updater, fetch } = setup({ file: other });
    await updater.check();
    expect(updater.state.inApp).toBe(false);
    await updater.download();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('downloads into its own folder, checks the file, and opens it', async () => {
    const { updater, dir, fetch, openInstaller, onChange } = setup();
    await updater.check();
    const steps: number[] = [];
    onChange.mockImplementation(() => steps.push(updater.state.progress));
    const twice = Promise.all([updater.download(), updater.download()]);
    updater.soon();
    await updater.tick();
    await twice;
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(updater.state).toMatchObject({ status: 'ready', progress: 100 });
    expect(steps).toContain(99);
    const [name] = readdirSync(dir);
    expect(name).toBe('DashApp_Tracker-1.5.0.exe');
    expect(new Uint8Array(readFileSync(join(dir, name!)))).toEqual(BYTES);
    await expect(updater.install()).resolves.toBe(true);
    expect(openInstaller).toHaveBeenCalledWith(join(dir, name!));
  });

  it('downloads by itself for who wants that, and tries again at the next look when it failed', async () => {
    const { at, auto, updater, fetch, openInstaller } = setup();
    auto.mockReturnValue(true);
    fetch.mockRejectedValueOnce(new Error('offline'));
    await updater.tick();
    expect(updater.state.status).toBe('failed');
    await updater.tick();
    expect(fetch).toHaveBeenCalledTimes(1);
    at.now += 6 * HOUR;
    await updater.tick();
    expect(updater.state.status).toBe('ready');
    expect(openInstaller).not.toHaveBeenCalled();
  });

  it('opens nothing that was changed after the download', async () => {
    const { updater, dir, openInstaller } = setup();
    await updater.check();
    await updater.download();
    writeFileSync(join(dir, readdirSync(dir)[0]!), 'something else');
    await expect(updater.install()).rejects.toMatchObject({ code: 'checksum' });
    expect(openInstaller).not.toHaveBeenCalled();
    expect(updater.state.status).toBe('failed');
    expect(existsSync(dir)).toBe(false);
  });

  it('deletes a file that is not what the server announced, or too large', async () => {
    const { updater, dir, fetch } = setup();
    await updater.check();
    fetch.mockResolvedValueOnce(new Response(new Uint8Array(1000)));
    await expect(updater.download()).rejects.toMatchObject({ code: 'checksum' });
    expect(existsSync(dir)).toBe(false);
    fetch.mockResolvedValueOnce(new Response(new Uint8Array(2000)));
    await expect(updater.download()).rejects.toMatchObject({ code: 'checksum' });
    expect([updater.state.status, existsSync(dir)]).toEqual(['failed', false]);
  });

  it('says when the download does not work', async () => {
    const { updater, fetch } = setup();
    await updater.check();
    const broken = new ReadableStream({ start: (controller) => controller.error(new Error('cut')) });
    for (const result of [() => Promise.reject(new Error('offline')), async () => new Response('', { status: 404 }), async () => new Response(null), async () => new Response(broken)]) {
      fetch.mockImplementationOnce(result);
      await expect(updater.download()).rejects.toMatchObject({ code: 'download' });
    }
    expect(updater.state.status).toBe('failed');
  });
});
