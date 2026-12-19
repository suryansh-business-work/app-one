import { app } from 'electron';
import { join } from 'node:path';
import type { Platform } from '../../shared/api.ts';
import { t } from '../../shared/texts.ts';
import { removeFile, tryWrite } from '../store/files.ts';

/** Started by the system: the window stays closed, the tray shows the app. */
export const HIDDEN = '--hidden';

/** Starts the app with the computer, or no longer. Linux desktops read a file instead of asking the system. */
export function setOpenAtLogin(platform: Platform, on: boolean, program: string): void {
  if (platform !== 'linux') {
    app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN] });
    return;
  }
  const file = join(app.getPath('appData'), 'autostart', 'dashapp-time-tracker.desktop');
  if (on) tryWrite(file, `[Desktop Entry]\nType=Application\nName=${t('app.name')}\nExec="${program}" ${HIDDEN}\nTerminal=false\n`);
  else removeFile(file);
}

export const startsHidden = (args: readonly string[]): boolean => args.includes(HIDDEN) || app.getLoginItemSettings().wasOpenedAtLogin;
