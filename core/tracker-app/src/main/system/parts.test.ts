import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { settingsOf } from '../test/answers.ts';
import * as electron from '../test/electron.ts';
import { temp } from '../test/temp.ts';
import { setOpenAtLogin, startsHidden } from './autostart.ts';
import { inputCounter } from './counter.ts';
import { frontReader, nativeFiles } from './front.ts';
import { placeInCorner } from './overlay.ts';
import { NONCE_MARK, ORIGIN, pageServer } from './pages.ts';
import { openPermission, permissionsOf } from './permissions.ts';
import { run } from './run.ts';
import { systemVault } from './vault.ts';
import { windowsPlace } from './windowsPlace.ts';

vi.mock('electron', () => import('../test/electron.ts'));

describe('counting keys and clicks', () => {
  it('adds one for each, starts and stops the system only once, and begins again at zero', () => {
    const keyboard = Object.assign(new EventEmitter(), { start: vi.fn(), stop: vi.fn() });
    const counter = inputCounter(vi.fn(), () => keyboard);
    counter.stop();
    counter.start();
    counter.start();
    for (const event of ['keyup', 'keyup', 'mousedown']) keyboard.emit(event);
    expect(counter.take()).toEqual({ keys: 2, clicks: 1 });
    expect(counter.take()).toEqual({ keys: 0, clicks: 0 });
    counter.stop();
    counter.start();
    expect([keyboard.start.mock.calls.length, keyboard.stop.mock.calls.length, keyboard.listenerCount('keyup')]).toEqual([2, 1, 1]);
  });

  it('goes on without counts when the system refuses', () => {
    const log = vi.fn();
    const counter = inputCounter(log, () => {
      throw new TypeError('not trusted');
    });
    counter.start();
    expect(log).toHaveBeenCalledWith('counter.failed', { reason: 'TypeError' });
    expect(counter.take()).toEqual({ keys: 0, clicks: 0 });
  });
});

describe('the app in front', () => {
  const files = nativeFiles(true, '/res', '/app');
  const active = { title: 'Plan.txt', owner: { name: 'Editor' } };

  it('lies next to a built app and in node_modules before that', () => {
    expect(files.program).toBe(join('/res', 'native', 'get-windows'));
    expect(nativeFiles(false, '/res', '/app').addon).toContain(join('node_modules', 'get-windows'));
  });

  it('is asked of the native part on Windows, and holds a title only when wanted', async () => {
    const load = vi.fn((_path: string) => ({ getActiveWindow: () => active }));
    const front = frontReader('win32', files, vi.fn(), vi.fn(), load);
    expect(await front(true)).toEqual({ name: 'Editor', title: 'Plan.txt' });
    expect(await front(false)).toEqual({ name: 'Editor', title: '' });
    expect(load).toHaveBeenCalledWith(files.addon);
  });

  it('does not even ask macOS for titles nobody wants', async () => {
    const ask = vi.fn(async (_file: string, _args: string[]) => JSON.stringify(active));
    const front = frontReader('darwin', files, ask, vi.fn());
    expect(await front(true)).toEqual({ name: 'Editor', title: 'Plan.txt' });
    expect(await front(false)).toEqual({ name: 'Editor', title: '' });
    expect(ask.mock.calls.map(([, args]) => args.length)).toEqual([1, 2]);
  });

  it('is read from X11 on Linux', async () => {
    const answers: Record<string, string> = {
      '-root': '_NET_ACTIVE_WINDOW(WINDOW): window id # 0x2a00003', '-id': 'WM_CLASS(STRING) = "code", "Code"\n_NET_WM_NAME(UTF8_STRING) = "a \\"quoted\\" name"',
    };
    const front = frontReader('linux', files, async (_, [first]) => answers[first!]!, vi.fn());
    expect(await front(true)).toEqual({ name: 'Code', title: 'a "quoted" name' });
    answers['-id'] = 'WM_CLASS:  not found.';
    expect(await front(true)).toEqual({ name: '', title: '' });
    for (const nobody of ['_NET_ACTIVE_WINDOW(WINDOW): window id # 0x0', '']) {
      answers['-root'] = nobody;
      expect(await front(true)).toBeNull();
    }
  });

  it('is unknown when the system does not say, which is logged once', async () => {
    const log = vi.fn();
    const front = frontReader('linux', files, async () => Promise.reject(new TypeError('no xprop')), log);
    expect([await front(true), await front(true)]).toEqual([null, null]);
    expect(log.mock.calls).toEqual([['front.failed', { reason: 'TypeError' }]]);
  });
});

describe('programs of the system', () => {
  it('run without a shell and give what they print, or fail', async () => {
    expect(await run(process.execPath, ['-e', 'process.stdout.write("$HOME;" + process.env.LC_ALL)'])).toBe('$HOME;C.UTF-8');
    await expect(run(process.execPath, ['-e', 'process.exit(3)'])).rejects.toThrow('Command failed');
  });
});

describe('the place on Windows', () => {
  it('is what the location service says, when that makes sense', async () => {
    const log = vi.fn();
    const answer = (text: string) => windowsPlace(async () => text, log);
    expect(await answer('{"latitude":1.5,"longitude":-2,"accuracy":10.4}')).toEqual({ latitude: 1.5, longitude: -2, accuracy: 10 });
    for (const odd of ['', '{"latitude":200,"longitude":0,"accuracy":1}', '{"latitude":"x"}', '5']) expect(await answer(odd)).toBeNull();
    expect(log).not.toHaveBeenCalled();
    expect(await answer('not JSON')).toBeNull();
    expect(log).toHaveBeenCalledWith('place.failed', { reason: 'SyntaxError' });
  });
});

describe('a photo in the corner', () => {
  const bitmap = (width: number, height: number, value: number) => ({ width, height, data: Buffer.alloc(width * height * 4, value) });

  it.each([['top-left', 16, 16], ['top-right', 22, 16], ['bottom-left', 16, 22], ['bottom-right', 22, 22]] as const)('%s', (corner, left, top) => {
    const { data } = placeInCorner(bitmap(40, 40, 1), bitmap(2, 2, 9), corner);
    const at = (x: number, y: number) => data[(y * 40 + x) * 4];
    expect([at(left, top), at(left + 1, top + 1), at(left + 2, top), at(left, top + 2), at(left - 1, top)]).toEqual([9, 9, 1, 1, 1]);
  });

  it('leaves a screen alone that is too small for it', () => {
    const tiny = bitmap(10, 10, 1);
    for (const corner of ['top-left', 'bottom-right'] as const) expect(placeInCorner(tiny, bitmap(2, 2, 9), corner)).toBe(tiny);
    const flat = bitmap(40, 17, 1);
    for (const corner of ['top-left', 'bottom-left'] as const) expect(placeInCorner(flat, bitmap(2, 2, 9), corner)).toBe(flat);
  });
});

describe('the pages of the app', () => {
  const files = () => {
    const root = temp();
    const dir = join(root, 'renderer');
    mkdirSync(dir);
    writeFileSync(join(dir, 'index.html'), `<style nonce="${NONCE_MARK}">`);
    writeFileSync(join(dir, 'a.png'), Buffer.from([0xff, 0x00]));
    writeFileSync(join(dir, 'notes.txt'), 'x');
    writeFileSync(join(root, 'secret.js'), 'x');
    return pageServer(dir);
  };

  it('get a new nonce with each load and a policy that allows nothing from outside', async () => {
    const serve = files();
    const [one, two] = [await serve({ url: `${ORIGIN}/index.html` }), await serve({ url: `${ORIGIN}/index.html` })];
    const nonce = /nonce="([^"]+)"/.exec(await one!.text())![1]!;
    const policy = one!.headers.get('content-security-policy')!;
    expect(policy).toContain(`'nonce-${nonce}'`);
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("connect-src 'none'");
    expect(policy).not.toMatch(/unsafe|https?:/);
    expect(await two!.text()).not.toContain(nonce);
  });

  it('come only from their own folder and only as what they are', async () => {
    const serve = files();
    const picture = await serve({ url: `${ORIGIN}/a.png` });
    expect([picture.headers.get('content-type'), [...new Uint8Array(await picture.arrayBuffer())]]).toEqual(['image/png', [0xff, 0]]);
    for (const path of ['/missing.js', '/notes.txt', '/..%2Fsecret.js', '/%2E%2E/secret.js', '/']) expect((await serve({ url: `${ORIGIN}${path}` })).status).toBe(404);
    expect((await serve({ url: 'dashapp-tracker://other/index.html' })).status).toBe(404);
  });
});

describe('what the system must allow', () => {
  const everything = settingsOf({ screenshots: { perInterval: 1 }, webcam: { enabled: true }, location: { enabled: true } });
  const { getMediaAccessStatus, isTrustedAccessibilityClient, askForMediaAccess } = electron.systemPreferences;
  const states = (...args: Parameters<typeof permissionsOf>) => Object.fromEntries(permissionsOf(...args).map(({ kind, state }) => [kind, state]));

  it('is nothing when nothing needs it', () => {
    expect(permissionsOf('win32', settingsOf(), undefined)).toEqual([]);
    expect(permissionsOf('linux', settingsOf(), 'x11')).toEqual([]);
    expect(states('darwin', settingsOf({ windowTitles: false }), undefined)).toEqual({ accessibility: 'granted' });
    expect(states('darwin', settingsOf(), undefined)).toEqual({ accessibility: 'granted', screen: 'granted' });
  });

  it('follows the settings of the organization and the answers of the system', () => {
    expect(states('darwin', everything, undefined)).toEqual({ screen: 'granted', accessibility: 'granted', camera: 'granted', location: 'unknown' });
    getMediaAccessStatus.mockReturnValue('not-determined');
    isTrustedAccessibilityClient.mockReturnValue(false);
    expect(states('darwin', everything, undefined)).toEqual({ screen: 'missing', accessibility: 'missing', camera: 'unknown', location: 'unknown' });
    for (const no of ['denied', 'restricted']) {
      getMediaAccessStatus.mockReturnValue(no);
      expect(states('win32', everything, undefined)).toEqual({ camera: 'missing', location: 'unknown' });
    }
    expect(states('linux', everything, 'wayland')).toEqual({ screen: 'unknown', camera: 'unknown', location: 'unknown' });
    expect(states('linux', everything, 'x11')).toMatchObject({ screen: 'granted' });
  });

  it('is asked by the system itself where it can, else its settings open', async () => {
    const { openExternal } = electron.shell;
    await openPermission('darwin', 'accessibility');
    expect(isTrustedAccessibilityClient).toHaveBeenCalledWith(true);
    expect(openExternal).toHaveBeenLastCalledWith(expect.stringContaining('Privacy_Accessibility'));
    openExternal.mockClear();
    askForMediaAccess.mockResolvedValueOnce(true);
    await openPermission('darwin', 'camera');
    await openPermission('linux', 'camera');
    expect(openExternal).not.toHaveBeenCalled();
    askForMediaAccess.mockResolvedValueOnce(false);
    await openPermission('darwin', 'camera');
    await openPermission('win32', 'location');
    expect(openExternal.mock.calls.map(([url]) => url)).toEqual([expect.stringContaining('Privacy_Camera'), 'ms-settings:privacy-location']);
  });
});

describe('the key store', () => {
  it('seals what only this person can open', () => {
    const vault = systemVault('win32');
    const sealed = vault.seal('dtk_secret');
    expect(sealed).not.toContain('dtk_secret');
    expect([vault.available(), vault.open(sealed)]).toEqual([true, 'dtk_secret']);
  });

  it('does not count when Linux only pretends to have one', () => {
    expect(systemVault('linux').available()).toBe(true);
    electron.safeStorage.getSelectedStorageBackend.mockReturnValueOnce('basic_text');
    expect(systemVault('linux').available()).toBe(false);
    electron.safeStorage.isEncryptionAvailable.mockReturnValueOnce(false);
    expect(systemVault('win32').available()).toBe(false);
  });
});

describe('starting with the computer', () => {
  it('is set in the system, or written as a file on Linux', () => {
    setOpenAtLogin('win32', true, 'app.exe');
    expect(electron.app.setLoginItemSettings).toHaveBeenCalledWith({ openAtLogin: true, args: ['--hidden'] });
    const dir = temp();
    electron.app.getPath.mockReturnValue(dir);
    const file = join(dir, 'autostart', 'dashapp-time-tracker.desktop');
    setOpenAtLogin('linux', true, '/opt/My Apps/tracker');
    expect(readFileSync(file, 'utf8')).toContain('Exec="/opt/My Apps/tracker" --hidden\n');
    setOpenAtLogin('linux', false, '');
    expect(existsSync(file)).toBe(false);
  });

  it('keeps the window closed', () => {
    expect([startsHidden(['app', '--hidden']), startsHidden(['app'])]).toEqual([true, false]);
    electron.app.getLoginItemSettings.mockReturnValueOnce({ wasOpenedAtLogin: true });
    expect(startsHidden(['app'])).toBe(true);
  });
});
