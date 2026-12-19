import { app, net, powerMonitor, protocol } from 'electron';
import { join } from 'node:path';
import type { Platform } from '../shared/api.ts';
import { commandRunner } from './commands.ts';
import { addresses } from './env.ts';
import { fileLog, reasonOf } from './store/log.ts';
import { startsHidden } from './system/autostart.ts';
import { computer } from './system/computer.ts';
import { Helper } from './system/helper.ts';
import { ORIGIN, pageServer, SCHEME } from './system/pages.ts';
import { StateTray } from './system/tray.ts';
import { systemVault } from './system/vault.ts';
import { guardContents, hiddenWindow, MainWindow, setMenu, setTheme } from './system/windows.ts';
import { Tracker } from './tracker.ts';

export const APP_ID = 'cloud.dashapp.timetracker';

/** Must run before the app is ready. */
export function prepare(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
  app.setAppUserModelId(APP_ID);
  app.enableSandbox();
}

/** Joins the tracker with the windows, the tray and the events of the system. */
export function start(platform: Platform): void {
  const dir = app.getPath('userData');
  const log = fileLog(join(dir, 'logs', 'app.log'), Date.now);
  process.on('uncaughtException', (error) => log('crash', { reason: reasonOf(error) }));
  process.on('unhandledRejection', (error) => log('crash.promise', { reason: reasonOf(error) }));
  protocol.handle(SCHEME, pageServer(join(import.meta.dirname, '../renderer')));

  const origin = (!app.isPackaged && process.env['ELECTRON_RENDERER_URL']) || ORIGIN;
  const resources = join(import.meta.dirname, '../../resources');
  const helper = new Helper(hiddenWindow, `${origin}/helper.html`, log);
  guardContents(() => helper);
  setMenu(platform);

  const open = () => window.show();
  const machine = computer({ platform, log, helper, onClick: open });
  const where = addresses(app.isPackaged, process.env);
  const tracker = new Tracker({
    dir, version: app.getVersion(), platform, arch: process.arch, addresses: where, machine, vault: systemVault(platform), log, random: Math.random,
    fetch: (url, init) => net.fetch(url, init), onState: () => changed(),
  });

  let quitting = false;
  const quit = () => {
    if (quitting) return;
    quitting = true;
    log('app.quit');
    void tracker.quit().finally(() => app.quit());
  };
  const changed = () => {
    setTheme(tracker.prefs.theme);
    window.setOpacity(tracker.prefs.opacity);
    window.send();
    tray.show(tracker.snapshot());
  };
  const run = commandRunner({ tracker, machine, log, trackerUrl: where.tracker, shell: { quit, hide: () => window.hide() }, onState: changed });
  const onClose = () => {
    if (quitting) return true;
    if (tracker.busy) {
      tracker.closing = true;
      changed();
    } else if (!tracker.prefs.background) {
      quit();
    } else {
      window.hide();
      tracker.tellHidden();
    }
    return false;
  };
  const window = new MainWindow({
    url: `${origin}/index.html`, icon: join(resources, 'icon.png'), hidden: startsHidden(process.argv), snapshot: () => tracker.snapshot(), run, onClose, onSessionEnd: () => tracker.shutDown(),
  });
  const tray = new StateTray(resources, {
    open, quit,
    start: () => void run('record.start', tracker.work),
    pause: () => void run('record.pause', undefined), resume: () => void run('record.resume', undefined), stop: () => void run('record.stop', undefined),
  });

  app.on('second-instance', open);
  app.on('activate', open);
  app.on('window-all-closed', () => {});
  app.on('before-quit', (event) => {
    if (quitting) return;
    event.preventDefault();
    quit();
  });
  powerMonitor.on('suspend', () => tracker.sleep());
  powerMonitor.on('resume', () => tracker.tick());
  powerMonitor.on('shutdown', () => tracker.shutDown());

  log('app.start', { version: app.getVersion(), platform });
  // The look of the sign-in page. Without a network the app shows its own.
  void tracker.signIn.find(tracker.prefs.login).catch((error: unknown) => log('look.failed', { reason: reasonOf(error) }));
  changed();
  setInterval(() => tracker.tick(), 1000);
}
