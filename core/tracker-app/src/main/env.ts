/** The addresses the app talks to. A built app always uses these; only a development run takes others from its environment. */
export type Addresses = { tracker: string; signIn: string };

export const LIVE: Addresses = { tracker: 'https://tracker.dashapp.cloud', signIn: 'https://app.dashapp.cloud' };

export function addresses(packaged: boolean, env: Readonly<Record<string, string | undefined>>): Addresses {
  if (packaged) return LIVE;
  return { tracker: env['TRACKER_API_URL'] ?? 'http://localhost:9126', signIn: env['TRACKER_SIGN_IN_URL'] ?? LIVE.signIn };
}
