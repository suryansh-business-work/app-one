import { EventEmitter } from 'node:events';
import { vi } from 'vitest';

// Stands in for Electron in the tests: `vi.mock('electron', () => import('../test/electron.ts'))`. What a test needs to
// answer differently it sets with `mockReturnValue`.

class Contents extends EventEmitter {
  mainFrame = { url: 'dashapp-tracker://app/index.html' };
  send = vi.fn();
  executeJavaScript = vi.fn<(code: string, gesture: boolean) => Promise<unknown>>(async () => null);
  setWindowOpenHandler = vi.fn<(handler: () => { action: string }) => void>();
}

export class BrowserWindow extends EventEmitter {
  static all: BrowserWindow[] = [];
  webContents = new Contents();
  visible = false;
  minimized = false;
  destroyed = false;
  opacity = 1;
  loadURL = vi.fn<(url: string) => Promise<void>>(async () => {});
  focus = vi.fn();
  restore = vi.fn(() => { this.minimized = false; });
  setOpacity = vi.fn((value: number) => { this.opacity = value; });
  options: Record<string, unknown>;

  constructor(options: Record<string, unknown> = {}) {
    super();
    this.options = options;
    BrowserWindow.all.push(this);
  }

  isVisible = () => this.visible;
  isMinimized = () => this.minimized;
  isDestroyed = () => this.destroyed;
  getOpacity = () => this.opacity;
  show = () => {
    this.visible = true;
    this.emit('show');
  };

  hide = () => {
    this.visible = false;
  };

  destroy = () => {
    this.destroyed = true;
  };
}

export class Notification extends EventEmitter {
  static all: Notification[] = [];
  static isSupported = vi.fn(() => true);
  show = vi.fn();
  options: { title: string; body: string; silent: boolean };

  constructor(options: Notification['options']) {
    super();
    this.options = options;
    Notification.all.push(this);
  }
}

type Entry = { label?: string; click?: () => void };

export class Tray extends EventEmitter {
  static all: Tray[] = [];
  image: unknown;
  setImage = vi.fn<(image: unknown) => void>();
  setToolTip = vi.fn<(text: string) => void>();
  setContextMenu = vi.fn<(menu: Entry[]) => void>();

  constructor(image: unknown) {
    super();
    this.image = image;
    Tray.all.push(this);
  }
}

export const Menu = { buildFromTemplate: vi.fn((template: Entry[]) => template), setApplicationMenu: vi.fn<(menu: object[]) => void>() };

/** A picture of one colour. Each step is written into its name, so that a test sees what was done to it. */
export class FakeImage {
  steps: string[];
  width: number;
  height: number;

  constructor(width: number, height: number, steps: string[] = []) {
    this.width = width;
    this.height = height;
    this.steps = steps;
  }

  isEmpty = () => this.width === 0;
  getSize = () => ({ width: this.width, height: this.height });
  resize = ({ width = this.width, height = Math.round((this.height * width) / this.width) }: { width?: number; height?: number }) => new FakeImage(width, height, [...this.steps, `${width}x${height}`]);
  toPNG = () => Buffer.from(JSON.stringify([this.width, this.height, this.steps]));
  toBitmap = () => Buffer.alloc(this.width * this.height * 4, 7);
  toJPEG = (quality: number): Buffer => Buffer.from(`${this.steps.join(' ')} q${quality}`);
}

export const nativeImage = {
  createFromPath: vi.fn((path: string) => path.replaceAll('\\', '/').split('/').at(-1)),
  createFromDataURL: vi.fn((_url: string) => new FakeImage(320, 240, ['photo'])),
  createFromBuffer: vi.fn((bytes: Buffer) => {
    const [width, height, steps] = JSON.parse(bytes.toString()) as [number, number, string[]];
    return new FakeImage(width, height, [...steps, 'written']);
  }),
  createFromBitmap: vi.fn((_data: Buffer, { width, height }: { width: number; height: number }) => new FakeImage(width, height, ['with photo'])),
};

const display = (id: number, width: number, height: number, scaleFactor = 1) => ({ id, size: { width, height }, scaleFactor });
export const screen = { getAllDisplays: vi.fn(() => [display(1, 1280, 720, 1.5), display(2, 1000, 500)]), getPrimaryDisplay: vi.fn(() => display(2, 1000, 500)) };
export const desktopCapturer = { getSources: vi.fn<(options: object) => Promise<{ display_id: string; thumbnail: FakeImage }[]>>(async () => []) };

export const app = Object.assign(new EventEmitter(), {
  isPackaged: true, getPath: vi.fn((name: string) => `/${name}`), getAppPath: vi.fn(() => '/app'), getLocale: vi.fn(() => 'en-US'), getVersion: vi.fn(() => '1.2.3'),
  setLoginItemSettings: vi.fn<(settings: object) => void>(), getLoginItemSettings: vi.fn(() => ({ wasOpenedAtLogin: false })),
  setAppUserModelId: vi.fn<(id: string) => void>(), enableSandbox: vi.fn(), quit: vi.fn(),
});
export const dialog = { showSaveDialog: vi.fn<(options: { defaultPath: string }) => Promise<{ filePath: string }>>(async () => ({ filePath: '' })) };
export const ipcMain = { handle: vi.fn<(channel: string, handler: (event: { senderFrame: object | null }, command: unknown, payload: unknown) => unknown) => void>() };
export const nativeTheme = { themeSource: 'system', shouldUseDarkColors: false };
export const net = { isOnline: vi.fn(() => true), fetch: vi.fn<(url: string, init: object) => Promise<Response>>(async () => new Response('{}', { status: 404 })) };
export const powerMonitor = Object.assign(new EventEmitter(), { getSystemIdleTime: vi.fn(() => 12), getSystemIdleState: vi.fn((_seconds: number) => 'active') });
export const protocol = { registerSchemesAsPrivileged: vi.fn<(schemes: object[]) => void>(), handle: vi.fn<(scheme: string, handler: unknown) => void>() };
export const safeStorage = {
  isEncryptionAvailable: vi.fn(() => true), getSelectedStorageBackend: vi.fn(() => 'gnome_libsecret'), encryptString: vi.fn((text: string) => Buffer.from(`#${text}`)),
  decryptString: vi.fn((bytes: Buffer) => bytes.toString().slice(1)),
};
type Ask = (contents: unknown, permission: string, answer: (allowed: boolean) => void) => void;
export const session = {
  defaultSession: {
    setPermissionRequestHandler: vi.fn<(handler: Ask) => void>(), setPermissionCheckHandler: vi.fn<(handler: (contents: unknown, permission: string) => boolean) => void>(),
    setDevicePermissionHandler: vi.fn<(handler: () => boolean) => void>(),
  },
};
export const shell = { openExternal: vi.fn<(url: string) => Promise<void>>(async () => {}), openPath: vi.fn<(path: string) => Promise<string>>(async () => ''), showItemInFolder: vi.fn<(path: string) => void>() };
export const systemPreferences = { getMediaAccessStatus: vi.fn((_kind: string) => 'granted'), isTrustedAccessibilityClient: vi.fn((_ask: boolean) => true), askForMediaAccess: vi.fn(async (_kind: string) => true) };
