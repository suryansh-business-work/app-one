/** The only web addresses the app opens: the sign-in site and the portals, over https. */
export function isOurs(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, username, port } = new URL(address);
  return protocol === 'https:' && username === '' && port === '' && (hostname === 'dashapp.cloud' || hostname.endsWith('.dashapp.cloud'));
}

/**
 * Where a press on the support contact leads: the mail program, or a page of ours. Any other page is only shown as text,
 * because an organization could write whatever it likes there.
 */
export function supportTarget(support: string): string | null {
  const address = support.replace(/^mailto:/, '');
  if (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(address)) return `mailto:${address}`;
  return isOurs(support) ? support : null;
}

export const supportLabel = (support: string): string => support.replace(/^(mailto:|https:\/\/)/, '').replace(/\/$/, '');
