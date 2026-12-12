/**
 * Settings for serving the portal on the internet behind a reverse proxy (for example https://app.dashapp.cloud).
 * With PORTAL_PUBLIC_ORIGIN unset the portal stays local-only and behaves exactly as before.
 *
 *   PORTAL_PUBLIC_ORIGIN   https origin the browser uses; its host and origin pass the DNS-rebinding and CSRF checks,
 *                          and the session cookie gets the Secure flag
 *   PORTAL_ALLOWED_EMAILS  comma-separated emails that may sign up on a public portal (nobody else can)
 *   PORTAL_TRUST_PROXY     1 to take the client IP from X-Real-IP (set by the proxy) for rate limits and login history
 */
export interface PublicMode {
  readonly origin: string | null;
  readonly host: string | null;
  readonly trustProxy: boolean;
  readonly allowedEmails: ReadonlySet<string>;
}

export function parsePublicMode(env: Readonly<Record<string, string | undefined>>): PublicMode {
  const raw = env.PORTAL_PUBLIC_ORIGIN?.trim();
  let origin: string | null = null;
  let host: string | null = null;
  if (raw) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new Error(`PORTAL_PUBLIC_ORIGIN is not a URL: ${raw}`);
    }
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
      throw new Error('PORTAL_PUBLIC_ORIGIN must be an https origin such as https://app.example.com');
    }
    origin = url.origin;
    host = url.host;
  }
  const allowedEmails = new Set(
    (env.PORTAL_ALLOWED_EMAILS ?? '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean),
  );
  return { origin, host, trustProxy: env.PORTAL_TRUST_PROXY === '1', allowedEmails };
}

export const PUBLIC_MODE: PublicMode = parsePublicMode(process.env);

/** A local portal lets anyone on this machine sign up; a public one only the allowed emails. */
export function signupAllowed(mode: PublicMode, email: string): boolean {
  return mode.origin === null || mode.allowedEmails.has(email.trim().toLowerCase());
}

/** The caller's IP: the proxy's X-Real-IP when it is trusted, otherwise the socket address. */
export function requestIp(mode: PublicMode, realIpHeader: string | string[] | undefined, socketAddress: string | undefined): string {
  if (mode.trustProxy && typeof realIpHeader === 'string' && realIpHeader.trim()) return realIpHeader.trim();
  return socketAddress ?? 'unknown';
}

/** Extra session-cookie attributes: Secure when the portal is served over https. */
export function cookieSecurity(mode: PublicMode): string {
  return mode.origin ? '; Secure' : '';
}

/** Host headers and origins allowed to reach the API: the local ones plus the public origin, if any. */
export function trustedHostsAndOrigins(mode: PublicMode, ports: readonly number[]): { hosts: Set<string>; origins: Set<string> } {
  const hosts = new Set(ports.flatMap((port) => [`127.0.0.1:${port}`, `localhost:${port}`]));
  const origins = new Set([...hosts].map((host) => `http://${host}`));
  if (mode.host && mode.origin) {
    hosts.add(mode.host);
    origins.add(mode.origin);
  }
  return { hosts, origins };
}
