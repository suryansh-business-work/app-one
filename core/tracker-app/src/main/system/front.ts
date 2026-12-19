import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Platform } from '../../shared/api.ts';
import type { Front } from '../record/usage.ts';
import { reasonOf, type Log } from '../store/log.ts';
import type { Run } from './run.ts';

type Active = { title: string; owner: { name: string } } | null | undefined;
type Addon = { getActiveWindow: () => Active };

/** Where the native parts of get-windows (MIT) lie: next to a built app, or in node_modules during development. */
export const nativeFiles = (packaged: boolean, resources: string, root: string): { addon: string; program: string } => (packaged
  ? { addon: join(resources, 'native', 'node-get-windows.node'), program: join(resources, 'native', 'get-windows') }
  : {
    addon: join(root, 'node_modules/get-windows/lib/binding/napi-9-win32-unknown-x64/node-get-windows.node'),
    program: join(root, 'node_modules/get-windows/main'),
  });

const quoted = (line: string | undefined) => [...(line ?? '').matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((match) => match[1]!.replace(/\\(.)/g, '$1'));

/** Linux under X11: the window manager says which window is active, the window its class and its name. */
async function activeOnLinux(run: Run): Promise<Active> {
  const id = /0x[0-9a-f]+/i.exec(await run('xprop', ['-root', '_NET_ACTIVE_WINDOW']))?.[0];
  if (!id || Number(id) === 0) return null;
  const lines = (await run('xprop', ['-id', id, 'WM_CLASS', '_NET_WM_NAME'])).split('\n');
  const of = (name: string) => quoted(lines.find((line) => line.startsWith(name)));
  return { title: of('_NET_WM_NAME')[0] ?? '', owner: { name: of('WM_CLASS').at(-1) ?? '' } };
}

/** What is in front. Without `titles` the window's name is not even asked for where the system allows that. */
export function frontReader(platform: Platform, files: { addon: string; program: string }, run: Run, log: Log, load: (path: string) => unknown = createRequire(import.meta.url)): (titles: boolean) => Promise<Front | null> {
  const ways: Record<Platform, (titles: boolean) => Promise<Active>> = {
    win32: async () => (load(files.addon) as Addon).getActiveWindow(),
    darwin: async (titles) => JSON.parse(await run(files.program, ['--no-accessibility-permission', ...(titles ? [] : ['--no-screen-recording-permission'])])) as Active,
    linux: () => activeOnLinux(run),
  };
  let failed = false;
  return async (titles) => {
    try {
      const active = await ways[platform](titles);
      return active ? { name: active.owner.name, title: titles ? active.title : '' } : null;
    } catch (error) {
      if (!failed) log('front.failed', { reason: reasonOf(error) });
      failed = true;
      return null;
    }
  };
}
