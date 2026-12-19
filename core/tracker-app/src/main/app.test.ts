import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STATE_CHANNEL } from '../shared/channels.ts';
import type { Snapshot } from '../shared/state.ts';
import { APP_ID, prepare, start } from './app.ts';
import { heartbeatOf } from './test/answers.ts';
import * as electron from './test/electron.ts';
import { settle, temp } from './test/temp.ts';
import { vaultOf, WHO } from './test/world.ts';
import { JsonFile } from './store/files.ts';

vi.mock('electron', () => import('./test/electron.ts'));
// The real counter would listen to this computer's keyboard.
vi.mock('./system/counter.ts', () => ({ inputCounter: () => ({ start: () => {}, stop: () => {}, take: () => ({ keys: 0, clicks: 0 }) }) }));
vi.mock('./system/vault.ts', () => ({ systemVault: () => vaultOf() }));

const ANSWER = heartbeatOf({ settings: { windowTitles: false } });
let stop: () => void;

beforeEach(() => {
  electron.BrowserWindow.all = [];
  electron.Tray.all = [];
  electron.Notification.all = [];
  electron.app.removeAllListeners();
  electron.powerMonitor.removeAllListeners();
  electron.app.isPackaged = true;
  Object.assign(process, { resourcesPath: '/res' });
  vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout'] });
  const before = { exception: process.listeners('uncaughtException'), rejection: process.listeners('unhandledRejection') };
  stop = () => {
    for (const listener of process.listeners('uncaughtException')) if (!before.exception.includes(listener)) process.off('uncaughtException', listener);
    for (const listener of process.listeners('unhandledRejection')) if (!before.rejection.includes(listener)) process.off('unhandledRejection', listener);
  };
});
afterEach(() => {
  stop();
  vi.clearAllTimers();
  vi.useRealTimers();
});

/** The app as the system starts it; with `signedIn` somebody is already known. */
async function running({ signedIn = true, prefs = {} } = {}) {
  const dir = temp();
  electron.app.getPath.mockReturnValue(dir);
  electron.net.fetch.mockImplementation(async (url) => {
    if (url.endsWith('/heartbeat')) return new Response(JSON.stringify(ANSWER));
    if (url.endsWith('/sync')) return new Response(JSON.stringify({ clockOffsetMs: 0, sessions: [], intervals: [], today: ANSWER.today }));
    return new Response('{}', { status: url.includes('/login-page') ? 404 : 200 });
  });
  if (signedIn) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'account.json'), JSON.stringify({ ...WHO, sealed: 'sealed:dtk' }));
    new JsonFile(join(dir, 'last-answer.json'), {}).set({ answer: ANSWER, allowedAt: Date.now(), consent: null, projects: { version: 'p1', list: [] } });
  }
  new JsonFile(join(dir, 'settings.json'), {}).set(prefs);
  start('win32');
  await settle();
  const window = electron.BrowserWindow.all[0]!;
  window.show();
  const snapshot = async () => {
    await settle();
    return window.webContents.send.mock.lastCall![1] as Snapshot;
  };
  const press = async (label: string) => {
    electron.Tray.all[0]!.setContextMenu.mock.lastCall![0].find((entry) => entry.label === label)!.click!();
    await settle();
  };
  const close = () => {
    const preventDefault = vi.fn();
    window.emit('close', { preventDefault });
    return preventDefault.mock.calls.length > 0;
  };
  const call = electron.ipcMain.handle.mock.calls[0]![1];
  const ask = async (command: string, payload?: unknown) => call({ senderFrame: window.webContents.mainFrame }, command, payload);
  return { dir, window, snapshot, press, close, ask, logged: () => readFileSync(join(dir, 'logs', 'app.log'), 'utf8') };
}

describe('the app', () => {
  it('prepares its own address and the sandbox before anything is ready', () => {
    prepare();
    expect(electron.protocol.registerSchemesAsPrivileged).toHaveBeenCalledWith([expect.objectContaining({ scheme: 'dashapp-tracker' })]);
    expect(electron.app.setAppUserModelId).toHaveBeenCalledWith(APP_ID);
    expect(electron.app.enableSandbox).toHaveBeenCalled();
  });

  it('opens its own pages, also when somebody sets another address in the environment', async () => {
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173');
    const { window, snapshot, logged } = await running({ signedIn: false });
    expect(window.loadURL).toHaveBeenCalledWith('dashapp-tracker://app/index.html');
    expect(await snapshot()).toMatchObject({ phase: 'signed-out', version: '1.2.3', platform: 'win32' });
    expect(logged()).toContain('look.failed');
    electron.app.isPackaged = false;
    electron.BrowserWindow.all = [];
    const development = await running({ signedIn: false });
    expect(development.window.loadURL).toHaveBeenCalledWith('http://localhost:5173/index.html');
    vi.unstubAllEnvs();
  });

  it('records from the tray, and the window hears of it every second', async () => {
    const { press, snapshot, window } = await running();
    const states = [];
    for (const label of ['Start', 'Pause', 'Go on', 'Stop']) {
      await press(label);
      states.push((await snapshot()).recording.state);
    }
    expect(states).toEqual(['recording', 'paused', 'recording', 'stopped']);
    const sent = window.webContents.send.mock.calls.length;
    vi.advanceTimersByTime(1000);
    await settle();
    expect(window.webContents.send.mock.calls.length).toBeGreaterThan(sent);
    expect(window.webContents.send.mock.lastCall![0]).toBe(STATE_CHANNEL);
  });

  it('hides when its window is closed, and asks while time is recorded', async () => {
    const { close, window, press, snapshot, ask } = await running();
    expect([close(), window.visible]).toEqual([true, false]);
    expect(electron.Notification.all.map(({ options }) => options.title)).toEqual(['The app is still open']);
    electron.Notification.all[0]!.emit('click');
    expect(window.visible).toBe(true);
    await press('Start');
    expect([close(), window.visible, (await snapshot()).closing]).toEqual([true, true, true]);
    await ask('closing.answer', { answer: 'background' });
    expect(window.visible).toBe(false);
    expect(electron.app.quit).not.toHaveBeenCalled();
  });

  it('quits when its window is closed, for who wants that', async () => {
    const { close } = await running({ prefs: { background: false } });
    expect(close()).toBe(true);
    await settle();
    expect(electron.app.quit).toHaveBeenCalledTimes(1);
    expect(close()).toBe(false);
  });

  it('looks the way the person chose', async () => {
    const { window, ask } = await running();
    await ask('prefs.set', { opacity: 80, theme: 'dark' });
    expect([window.opacity, electron.nativeTheme.themeSource]).toEqual([0.8, 'dark']);
  });

  it('closes what is recorded before it quits, once', async () => {
    const { press, dir } = await running();
    await press('Start');
    const preventDefault = vi.fn();
    electron.app.emit('before-quit', { preventDefault });
    await press('Quit');
    electron.app.emit('before-quit', { preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15_000);
    await settle();
    expect(electron.app.quit).toHaveBeenCalledTimes(1);
    expect(readFileSync(join(dir, 'logs', 'app.log'), 'utf8')).toContain('record.stop');
  });

  it('follows the system: a second start, sleep, waking up and shutting down', async () => {
    const { window, press, snapshot } = await running();
    window.hide();
    electron.app.emit('window-all-closed');
    electron.app.emit('second-instance');
    expect(window.visible).toBe(true);
    await press('Start');
    electron.powerMonitor.emit('suspend');
    electron.powerMonitor.emit('resume');
    expect((await snapshot()).recording.pause).toBe('sleep');
    electron.powerMonitor.emit('shutdown');
    vi.advanceTimersByTime(1000);
    expect((await snapshot()).recording.state).toBe('stopped');
    await press('Start');
    window.emit('session-end');
    vi.advanceTimersByTime(1000);
    expect((await snapshot()).recording.state).toBe('stopped');
  });

  it('writes a crash into its log, without what the mistake said', async () => {
    const { logged } = await running({ signedIn: false });
    process.listeners('uncaughtException').at(-1)!(new TypeError('secret title'), 'uncaughtException');
    process.listeners('unhandledRejection').at(-1)!(new RangeError('secret title'), Promise.resolve());
    expect(logged()).toMatch(/crash.*TypeError[\s\S]*crash\.promise.*RangeError/);
    expect(logged()).not.toContain('secret title');
  });

  it('gives the hidden page its right only through the rules of the windows', async () => {
    await running({ signedIn: false });
    expect(electron.session.defaultSession.setPermissionCheckHandler.mock.calls[0]![0](null, 'media')).toBe(false);
  });
});
