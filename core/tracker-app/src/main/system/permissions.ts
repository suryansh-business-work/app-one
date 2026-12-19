import { shell, systemPreferences } from 'electron';
import type { Platform, Settings } from '../../shared/api.ts';
import type { Permission, PermissionKind } from '../../shared/state.ts';

const PRIVACY = 'x-apple.systempreferences:com.apple.preference.security?Privacy_';

/** The page of the system's settings for a permission. Linux has no common one. */
const PAGES: Readonly<Record<Platform, Partial<Record<PermissionKind, string>>>> = {
  darwin: { screen: `${PRIVACY}ScreenCapture`, accessibility: `${PRIVACY}Accessibility`, camera: `${PRIVACY}Camera`, location: `${PRIVACY}LocationServices` },
  win32: { camera: 'ms-settings:privacy-webcam', location: 'ms-settings:privacy-location' },
  linux: {},
};

const media = (kind: 'camera' | 'screen'): Permission['state'] => {
  const status = systemPreferences.getMediaAccessStatus(kind);
  if (status === 'granted') return 'granted';
  return status === 'denied' || status === 'restricted' || kind === 'screen' ? 'missing' : 'unknown';
};

/** What the system must allow for what the organization switched on, and nothing else. */
export function permissionsOf(platform: Platform, { screenshots, windowTitles, webcam, location }: Settings, session: string | undefined): Permission[] {
  const list: Permission[] = [];
  const add = (kind: PermissionKind, state: Permission['state']) => list.push({ kind, state });
  const sees = screenshots.perInterval > 0;
  if (platform === 'darwin') {
    if (sees || windowTitles) add('screen', media('screen'));
    add('accessibility', systemPreferences.isTrustedAccessibilityClient(false) ? 'granted' : 'missing');
  }
  if (platform === 'linux' && sees) add('screen', session === 'wayland' ? 'unknown' : 'granted');
  if (webcam.enabled && sees) add('camera', platform === 'linux' ? 'unknown' : media('camera'));
  if (location.enabled) add('location', 'unknown');
  return list;
}

/** Lets the system ask where it can, and else opens its settings. */
export async function openPermission(platform: Platform, kind: PermissionKind): Promise<void> {
  if (platform === 'darwin' && kind === 'accessibility') systemPreferences.isTrustedAccessibilityClient(true);
  if (platform === 'darwin' && kind === 'camera' && (await systemPreferences.askForMediaAccess('camera'))) return;
  const page = PAGES[platform][kind];
  if (page) await shell.openExternal(page);
}
