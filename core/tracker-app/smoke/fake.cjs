// Loaded before the app in the smoke test (`electron -r`): stands in for everything that would watch or change the real
// computer. No key, no click, no window and no screen of the machine is read, and no browser opens.
const Module = require('node:module');
const electron = require('electron');

const listeners = {};
const fakes = {
  'uiohook-napi': { uIOhook: { on: (event, listener) => { listeners[event] = listener; }, start: () => {}, stop: () => {} } },
  'node-get-windows.node': { getActiveWindow: () => ({ title: 'A window of the test', owner: { name: 'Test Editor' } }) },
};
const load = Module._load;
Module._load = (request, ...rest) => {
  const name = Object.keys(fakes).find((end) => request.endsWith(end));
  return name ? fakes[name] : load(request, ...rest);
};

/** What the test reads and does with `app.evaluate`. */
globalThis.smoke = {
  opened: [], told: [],
  press: (keys, clicks) => {
    for (let n = 0; n < keys; n += 1) listeners.keyup({ keycode: 30 });
    for (let n = 0; n < clicks; n += 1) listeners.mousedown({ button: 1 });
  },
};

void electron.app.whenReady().then(() => { // oxlint-disable-line promise/always-return
  const { desktopCapturer, nativeImage, Notification, powerMonitor, screen, shell } = electron;
  shell.openExternal = async (url) => { globalThis.smoke.opened.push(url); };
  Notification.isSupported = () => false;
  powerMonitor.getSystemIdleTime = () => 0;
  powerMonitor.getSystemIdleState = () => 'active';
  electron.app.setLoginItemSettings = () => {};
  desktopCapturer.getSources = async ({ thumbnailSize: { width } }) => {
    const height = Math.round(width / 2);
    return [{ display_id: String(screen.getPrimaryDisplay().id), thumbnail: nativeImage.createFromBitmap(Buffer.alloc(width * height * 4, 200), { width, height }) }];
  };
});
