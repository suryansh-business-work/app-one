import { Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron';
import { join } from 'node:path';
import type { Snapshot } from '../../shared/state.ts';
import { t, type TextKey } from '../../shared/texts.ts';
import { clockTime } from '../../shared/time.ts';

export type TrayActions = { open: () => void; start: () => void; pause: () => void; resume: () => void; stop: () => void; quit: () => void };

/** The icon next to the clock: its colour, its name and its menu always say whether time is recorded. */
export class StateTray {
  #tray: Tray;
  #dir: string;
  #actions: TrayActions;
  #shown = '';

  constructor(dir: string, actions: TrayActions) {
    this.#dir = dir;
    this.#actions = actions;
    this.#tray = new Tray(this.#icon('stopped'));
    this.#tray.on('click', actions.open);
  }

  show({ phase, recording: { state, pause }, today }: Pick<Snapshot, 'phase' | 'recording' | 'today'>): void {
    const line = t(pause === null ? (`record.${state}` satisfies TextKey) : 'record.paused');
    const time = today ? t('tray.today', { time: clockTime(today.activeMs + today.offComputerMs) }) : '';
    // Rebuilding the menu each second would close it under the pointer.
    const key = [phase, state, line, time].join('|');
    if (key === this.#shown) return;
    this.#shown = key;
    this.#tray.setImage(this.#icon(state));
    this.#tray.setToolTip([t('app.name'), line, time].filter(Boolean).join(' · '));
    this.#tray.setContextMenu(Menu.buildFromTemplate([
      { label: line, enabled: false },
      ...(time ? [{ label: time, enabled: false }] : []),
      { type: 'separator' },
      ...(phase === 'ready' ? this.#record(state) : []),
      { label: t('tray.open'), click: this.#actions.open },
      { label: t('tray.quit'), click: this.#actions.quit },
    ]));
  }

  #record(state: Snapshot['recording']['state']): MenuItemConstructorOptions[] {
    const { start, pause, resume, stop } = this.#actions;
    const end: MenuItemConstructorOptions[] = [{ label: t('record.stop'), click: stop }, { type: 'separator' }];
    if (state === 'stopped') return [{ label: t('record.start'), click: start }, { type: 'separator' }];
    return [state === 'paused' ? { label: t('record.resume'), click: resume } : { label: t('record.pause'), click: pause }, ...end];
  }

  #icon = (state: string) => nativeImage.createFromPath(join(this.#dir, `tray-${state}.png`));
}
