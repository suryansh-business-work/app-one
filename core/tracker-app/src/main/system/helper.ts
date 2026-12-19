import type { BrowserWindow, WebContents } from 'electron';
import type { Fix } from '../machine.ts';
import { reasonOf, type Log } from '../store/log.ts';

type Task = 'photo' | 'place';

/** What the hidden page may use, and only while that task runs. */
const PERMISSION: Readonly<Record<Task, string>> = { photo: 'media', place: 'geolocation' };
const TIMEOUT_MS = 20_000;

/**
 * Only a web page can open a camera or ask for a location, so a hidden one is made for each task and closed right after
 * it. The app's visible window never gets these rights.
 */
export class Helper {
  #open: () => BrowserWindow;
  #url: string;
  #log: Log;
  #allowed: { contents: WebContents; permission: string } | null = null;

  constructor(open: () => BrowserWindow, url: string, log: Log) {
    this.#open = open;
    this.#url = url;
    this.#log = log;
  }

  allows(contents: WebContents | null, permission: string): boolean {
    return this.#allowed !== null && contents === this.#allowed.contents && permission === this.#allowed.permission;
  }

  /** One frame of the camera as a data address, or null. */
  async photo(): Promise<string | null> {
    const result = await this.#run('photo');
    return typeof result === 'string' && result.startsWith('data:image/jpeg;base64,') ? result : null;
  }

  async place(): Promise<Fix | null> {
    return asFix(await this.#run('place'));
  }

  async #run(task: Task): Promise<unknown> {
    if (this.#allowed) return null;
    const window = this.#open();
    this.#allowed = { contents: window.webContents, permission: PERMISSION[task] };
    let timer: NodeJS.Timeout | undefined;
    try {
      await window.loadURL(this.#url);
      const late = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), TIMEOUT_MS);
      });
      return await Promise.race([window.webContents.executeJavaScript(`dashappHelper.${task}()`, true) as Promise<unknown>, late]);
    } catch (error) {
      this.#log('helper.failed', { task, reason: reasonOf(error) });
      return null;
    } finally {
      clearTimeout(timer);
      this.#allowed = null;
      window.destroy();
    }
  }
}

/** A location that makes sense, or null. */
export function asFix(value: unknown): Fix | null {
  if (typeof value !== 'object' || value === null) return null;
  const { latitude, longitude, accuracy } = value as Partial<Fix>;
  if (![latitude, longitude, accuracy].every((part) => Number.isFinite(part))) return null;
  return Math.abs(latitude!) <= 90 && Math.abs(longitude!) <= 180 ? { latitude: latitude!, longitude: longitude!, accuracy: Math.max(0, Math.round(accuracy!)) } : null;
}
