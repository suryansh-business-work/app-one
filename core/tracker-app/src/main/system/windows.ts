import { app, BrowserWindow, ipcMain, Menu, nativeTheme, session, type MenuItemConstructorOptions, type WebContents, type WebFrameMain } from 'electron';
import { join } from 'node:path';
import type { Platform } from '../../shared/api.ts';
import { CALL_CHANNEL, STATE_CHANNEL } from '../../shared/channels.ts';
import type { Reply } from '../../shared/commands.ts';
import type { Snapshot, ThemeChoice } from '../../shared/state.ts';
import { t } from '../../shared/texts.ts';
import type { Helper } from './helper.ts';

const COLORS = { light: '#f6f5f8', dark: '#0d0c10' };

/** Every window: no Node, no shared memory with the preload script, and the sandbox of Chromium. */
const SAFE = { contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, webviewTag: false, spellcheck: false, navigateOnDragDrop: false };

/** Rules for everything that shows a page: it stays on that page, opens nothing and gets no permission by itself. */
export function guardContents(helper: () => Helper): void {
  app.on('web-contents-created', (_, contents) => {
    contents.on('will-navigate', (event) => event.preventDefault());
    contents.on('will-redirect', (event) => event.preventDefault());
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
  const allowed = (contents: WebContents | null, permission: string) => helper().allows(contents, permission);
  session.defaultSession.setPermissionRequestHandler((contents, permission, answer) => answer(allowed(contents, permission)));
  session.defaultSession.setPermissionCheckHandler((contents, permission) => allowed(contents, permission));
  session.defaultSession.setDevicePermissionHandler(() => false);
}

/** A window nobody sees, for one task of the helper. */
export const hiddenWindow = (): BrowserWindow => new BrowserWindow({ show: false, width: 640, height: 480, webPreferences: { ...SAFE, devTools: false, backgroundThrottling: false } });

export type MainWindowOptions = {
  url: string; icon: string; hidden: boolean;
  snapshot: () => Snapshot;
  run: (command: unknown, payload: unknown) => Promise<Reply>;
  /** The person closes the window: true lets it go. */
  onClose: () => boolean;
  /** Windows ends the session: there is no time left. */
  onSessionEnd: () => void;
};

/** The one window of the app. Closing hides it, so that the tray and the recording go on. */
export class MainWindow {
  #window: BrowserWindow;
  #options: MainWindowOptions;
  #planned = false;

  constructor(options: MainWindowOptions) {
    this.#options = options;
    this.#window = new BrowserWindow({
      show: false, width: 1120, height: 780, minWidth: 360, minHeight: 480, title: t('app.name'), icon: options.icon, autoHideMenuBar: true,
      backgroundColor: COLORS[nativeTheme.shouldUseDarkColors ? 'dark' : 'light'],
      webPreferences: { ...SAFE, preload: join(import.meta.dirname, '../preload/index.cjs'), devTools: !app.isPackaged },
    });
    this.#window.on('close', (event) => {
      if (!options.onClose()) event.preventDefault();
    });
    this.#window.on('session-end', options.onSessionEnd);
    this.#window.on('show', () => this.send());
    if (!options.hidden) this.#window.once('ready-to-show', () => this.show());
    ipcMain.handle(CALL_CHANNEL, (event, command: unknown, payload: unknown) => {
      if (!this.#isOurs(event.senderFrame)) throw new Error('Refused');
      return options.run(command, payload);
    });
    void this.#window.loadURL(options.url);
  }

  /** Only the page itself may call, not a frame in it or another page. */
  #isOurs(frame: WebFrameMain | null): boolean {
    return frame !== null && frame === this.#window.webContents.mainFrame && new URL(frame.url).origin === new URL(this.#options.url).origin;
  }

  show(): void {
    if (this.#window.isMinimized()) this.#window.restore();
    this.#window.show();
    this.#window.focus();
  }

  hide(): void {
    this.#window.hide();
  }

  /** How solid the window is, in percent. Linux ignores it. */
  setOpacity(percent: number): void {
    if (Math.round(this.#window.getOpacity() * 100) !== percent) this.#window.setOpacity(percent / 100);
  }

  /** Gives the page the newest state, at most once per turn and only while somebody can see it. */
  send(): void {
    if (this.#planned || this.#window.isDestroyed() || !this.#window.isVisible()) return;
    this.#planned = true;
    setImmediate(() => {
      this.#planned = false;
      if (!this.#window.isDestroyed()) this.#window.webContents.send(STATE_CHANNEL, this.#options.snapshot());
    });
  }
}

export function setTheme(theme: ThemeChoice): void {
  if (nativeTheme.themeSource !== theme) nativeTheme.themeSource = theme;
}

/** Copy, paste and zoom by keyboard need a menu; on Windows and Linux it shows with the Alt key. */
export function setMenu(platform: Platform): void {
  const view: MenuItemConstructorOptions = { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] };
  Menu.setApplicationMenu(Menu.buildFromTemplate([...(platform === 'darwin' ? [{ role: 'appMenu' as const }] : []), { role: 'editMenu' }, view, { role: 'windowMenu' }]));
}
