import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CALL_CHANNEL, STATE_CHANNEL } from '../../shared/channels.ts';
import type { Snapshot } from '../../shared/state.ts';
import * as electron from '../test/electron.ts';
import { settle } from '../test/temp.ts';
import { Helper } from './helper.ts';
import { StateTray } from './tray.ts';
import { guardContents, hiddenWindow, MainWindow, setMenu, setTheme } from './windows.ts';

vi.mock('electron', () => import('../test/electron.ts'));

const URL_OF_PAGE = 'dashapp-tracker://app/index.html';
const SNAPSHOT = { version: '1' } as Snapshot;
const last = () => electron.BrowserWindow.all.at(-1)!;

beforeEach(() => {
  electron.BrowserWindow.all = [];
  electron.Tray.all = [];
  electron.app.removeAllListeners();
  Object.assign(electron.nativeTheme, { themeSource: 'system', shouldUseDarkColors: false });
});

function mainWindow(hidden = false) {
  const options = { url: URL_OF_PAGE, icon: 'icon.png', hidden, snapshot: () => SNAPSHOT, run: vi.fn(async () => ({ ok: true as const, value: 5 })), onClose: vi.fn(() => false), onSessionEnd: vi.fn() };
  return { ...options, main: new MainWindow(options), window: last() };
}

describe('every window', () => {
  it('has no Node, its own context and the sandbox', () => {
    mainWindow();
    hiddenWindow();
    const [main, helper] = electron.BrowserWindow.all.map(({ options }) => options);
    for (const { webPreferences } of [main!, helper!]) {
      expect(webPreferences).toMatchObject({ contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, webviewTag: false, devTools: false });
    }
    expect(helper).toMatchObject({ show: false });
  });

  it('stays on its page, opens nothing and gets no right by itself', () => {
    const allows = vi.fn((_: unknown, permission: string) => permission === 'media');
    guardContents(() => ({ allows }) as unknown as Helper);
    const { webContents } = new electron.BrowserWindow();
    electron.app.emit('web-contents-created', {}, webContents);
    for (const event of ['will-navigate', 'will-redirect', 'will-attach-webview']) {
      const preventDefault = vi.fn();
      webContents.emit(event, { preventDefault });
      expect(preventDefault).toHaveBeenCalled();
    }
    expect(webContents.setWindowOpenHandler.mock.calls[0]![0]()).toEqual({ action: 'deny' });
    const { setPermissionRequestHandler, setPermissionCheckHandler, setDevicePermissionHandler } = electron.session.defaultSession;
    const answer = vi.fn();
    for (const permission of ['media', 'geolocation']) setPermissionRequestHandler.mock.calls[0]![0](webContents, permission, answer);
    expect(answer.mock.calls).toEqual([[true], [false]]);
    expect(setPermissionCheckHandler.mock.calls[0]![0](null, 'notifications')).toBe(false);
    expect(setDevicePermissionHandler.mock.calls[0]![0]()).toBe(false);
  });
});

describe('the main window', () => {
  it('shows itself when it is ready, unless the system started the app', () => {
    const { window } = mainWindow();
    expect(window.loadURL).toHaveBeenCalledWith(URL_OF_PAGE);
    window.emit('ready-to-show');
    expect(window.visible).toBe(true);
    electron.nativeTheme.shouldUseDarkColors = true;
    const { window: quiet, main } = mainWindow(true);
    quiet.emit('ready-to-show');
    expect([quiet.visible, quiet.options['backgroundColor']]).toEqual([false, '#0d0c10']);
    quiet.minimized = true;
    main.show();
    expect([quiet.visible, quiet.minimized]).toEqual([true, false]);
    main.hide();
    expect(quiet.visible).toBe(false);
  });

  it('is as solid as the person wants it', () => {
    const { main, window } = mainWindow();
    for (const percent of [100, 80, 80]) main.setOpacity(percent);
    expect(window.setOpacity.mock.calls).toEqual([[0.8]]);
  });

  it('asks before it closes, and passes the end of the session on', () => {
    const { window, onClose, onSessionEnd } = mainWindow();
    const preventDefault = vi.fn();
    window.emit('close', { preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    onClose.mockReturnValue(true);
    window.emit('close', { preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    window.emit('session-end');
    expect(onSessionEnd).toHaveBeenCalled();
  });

  it('listens only to its own page', async () => {
    const { window, run } = mainWindow();
    const [channel, handler] = electron.ipcMain.handle.mock.calls[0]!;
    expect(channel).toBe(CALL_CHANNEL);
    await expect(handler({ senderFrame: window.webContents.mainFrame }, 'state', undefined)).resolves.toEqual({ ok: true, value: 5 });
    for (const senderFrame of [null, { url: URL_OF_PAGE }]) expect(() => handler({ senderFrame }, 'state', undefined)).toThrow('Refused');
    window.webContents.mainFrame.url = 'https://evil.test/';
    expect(() => handler({ senderFrame: window.webContents.mainFrame }, 'state', undefined)).toThrow('Refused');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('gets the newest state once per turn, and only while somebody sees it', async () => {
    const { main, window } = mainWindow();
    main.send();
    await settle();
    expect(window.webContents.send).not.toHaveBeenCalled();
    main.show();
    main.send();
    main.send();
    await settle();
    expect(window.webContents.send.mock.calls).toEqual([[STATE_CHANNEL, SNAPSHOT]]);
    main.send();
    window.destroy();
    await settle();
    main.send();
    await settle();
    expect(window.webContents.send).toHaveBeenCalledTimes(1);
  });
});

describe('theme and menu', () => {
  it('follow the person and the system', () => {
    setTheme('dark');
    setTheme('dark');
    expect(electron.nativeTheme.themeSource).toBe('dark');
    for (const platform of ['darwin', 'win32'] as const) setMenu(platform);
    expect(electron.Menu.setApplicationMenu.mock.calls.map(([menu]) => menu.length)).toEqual([4, 3]);
  });
});

describe('the tray', () => {
  const actions = { open: vi.fn(), start: vi.fn(), pause: vi.fn(), resume: vi.fn(), stop: vi.fn(), quit: vi.fn() };
  const state = (recording: Snapshot['recording']['state'], phase: Snapshot['phase'] = 'ready', activeMs: number | null = 3_600_000) =>
    ({ phase, recording: { state: recording, pause: recording === 'paused' ? 'idle' : null }, today: activeMs === null ? null : { activeMs, offComputerMs: 0 } }) as Parameters<StateTray['show']>[0];

  it('always says whether time is recorded, and offers what is possible', () => {
    const tray = new StateTray('/res', actions);
    const icon = electron.Tray.all[0]!;
    const shown = () => ({ image: icon.setImage.mock.lastCall![0], tip: icon.setToolTip.mock.lastCall![0], labels: icon.setContextMenu.mock.lastCall![0].map(({ label }) => label).filter(Boolean) });
    tray.show(state('recording'));
    expect(shown()).toEqual({ image: 'tray-recording.png', tip: 'DashApp Time Tracker · Recording · Today: 1:00', labels: ['Recording', 'Today: 1:00', 'Pause', 'Stop', 'Open', 'Quit'] });
    tray.show(state('paused'));
    expect(shown()).toMatchObject({ image: 'tray-paused.png', labels: ['Paused', 'Today: 1:00', 'Go on', 'Stop', 'Open', 'Quit'] });
    tray.show(state('stopped'));
    expect(shown().labels).toEqual(['Not recording', 'Today: 1:00', 'Start', 'Open', 'Quit']);
    tray.show(state('stopped', 'signed-out', null));
    expect(shown()).toEqual({ image: 'tray-stopped.png', tip: 'DashApp Time Tracker · Not recording', labels: ['Not recording', 'Open', 'Quit'] });
    const times = icon.setContextMenu.mock.calls.length;
    tray.show(state('stopped', 'signed-out', null));
    expect(icon.setContextMenu).toHaveBeenCalledTimes(times);
    icon.emit('click');
    expect(actions.open).toHaveBeenCalled();
  });
});

describe('the hidden helper', () => {
  const helperWith = (answer: unknown) => {
    const log = vi.fn();
    const open = vi.fn(() => {
      const window = new electron.BrowserWindow();
      window.webContents.executeJavaScript.mockImplementation(async () => answer);
      return window as unknown as Electron.BrowserWindow;
    });
    return { helper: new Helper(open, 'dashapp-tracker://app/helper.html', log), open, log };
  };

  it('gets its one right only while its task runs, and is gone after it', async () => {
    const { helper, open } = helperWith('data:image/jpeg;base64,AAAA');
    const running = helper.photo();
    const { webContents } = last();
    const contents = webContents as unknown as Electron.WebContents;
    expect([helper.allows(contents, 'media'), helper.allows(contents, 'geolocation'), helper.allows(null, 'media')]).toEqual([true, false, false]);
    expect(await helper.photo()).toBeNull();
    expect(await running).toBe('data:image/jpeg;base64,AAAA');
    expect([helper.allows(contents, 'media'), last().destroyed, open.mock.calls.length]).toEqual([false, true, 1]);
    expect(webContents.executeJavaScript).toHaveBeenCalledWith('dashappHelper.photo()', true);
  });

  it('gives only what makes sense', async () => {
    expect(await helperWith('https://evil.test/x.jpg').helper.photo()).toBeNull();
    expect(await helperWith(null).helper.photo()).toBeNull();
    expect(await helperWith({ latitude: 1, longitude: 2, accuracy: -3 }).helper.place()).toEqual({ latitude: 1, longitude: 2, accuracy: 0 });
    expect(await helperWith({ latitude: 1, longitude: 200, accuracy: 3 }).helper.place()).toBeNull();
    expect(await helperWith('x').helper.place()).toBeNull();
  });

  it('gives up when the page fails or never answers', async () => {
    const { helper, log } = helperWith(null);
    const failing = helper.photo();
    last().webContents.executeJavaScript.mockRejectedValue(new TypeError('no camera'));
    expect(await failing).toBeNull();
    expect(log).toHaveBeenCalledWith('helper.failed', { task: 'photo', reason: 'TypeError' });
    vi.useFakeTimers();
    const slow = helper.place();
    last().webContents.executeJavaScript.mockReturnValue(Promise.withResolvers<never>().promise);
    await vi.advanceTimersByTimeAsync(20_000);
    vi.useRealTimers();
    expect([await slow, last().destroyed]).toEqual([null, true]);
  });
});
