import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';

/** The app's own pages have an address of their own instead of `file:`, which would give them more rights than they need. */
export const SCHEME = 'dashapp-tracker';
export const ORIGIN = `${SCHEME}://app`;
/** Stands in index.html where each load gets its own random value, so that only the app's own styles count. */
export const NONCE_MARK = '__STYLE_NONCE__';

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png',
};

/** Nothing from the network, no inline script, no form that leaves, no frame. */
export const policy = (nonce: string): string => [
  "default-src 'none'", "script-src 'self'", `style-src 'self' 'nonce-${nonce}'`, "img-src 'self' data:", "font-src 'self'", "connect-src 'none'", "media-src 'self' blob:", "base-uri 'none'",
  "form-action 'none'", "frame-ancestors 'none'", "object-src 'none'",
].join('; ');

/** Answers the windows from the built files in `dir`, and from nowhere else. */
export function pageServer(dir: string): (request: { url: string }) => Promise<Response> {
  return async ({ url }) => {
    const { pathname, host } = new URL(url);
    const file = normalize(join(dir, decodeURIComponent(pathname)));
    const type = TYPES[extname(file)];
    if (host !== 'app' || !type || !file.startsWith(dir + sep)) return new Response(null, { status: 404 });
    let bytes: Buffer;
    try {
      bytes = await readFile(file);
    } catch {
      return new Response(null, { status: 404 });
    }
    const nonce = randomBytes(16).toString('base64');
    const body = type.startsWith('text/html') ? bytes.toString('utf8').replaceAll(NONCE_MARK, nonce) : new Uint8Array(bytes);
    return new Response(body, {
      headers: { 'content-type': type, 'content-security-policy': policy(nonce), 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-opener-policy': 'same-origin' },
    });
  };
}
