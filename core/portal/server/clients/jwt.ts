import { createPrivateKey, sign } from 'node:crypto';

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Signs a JWT with ES256 (App Store Connect) or RS256 (Google service accounts) using Node's built-in crypto. */
export function signJwt(alg: 'ES256' | 'RS256', header: Record<string, string>, payload: Record<string, unknown>, privateKeyPem: string): string {
  const data = `${encode({ alg, typ: 'JWT', ...header })}.${encode(payload)}`;
  const key = createPrivateKey(privateKeyPem);
  const signature = alg === 'ES256'
    ? sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' })
    : sign('sha256', Buffer.from(data), key);
  return `${data}.${signature.toString('base64url')}`;
}
