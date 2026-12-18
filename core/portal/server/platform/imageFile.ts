/** Uploaded images (organization logos and login pages): the size limit and the file's real signature. */
import type { ServerResponse } from 'node:http';
import { Binary } from 'mongodb';
import { HttpError } from '../validate.ts';

export type StoredImage = { mime: string; data: Binary };

const SIGNATURES: Record<string, (b: Buffer) => boolean> = {
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

/** Decodes a base64 upload, or answers 400 when it is empty, too large, or not the type it claims to be. */
export function readImage(input: { mime: string; data: string }, maxBytes: number, tooLarge: string, field = ''): StoredImage {
  const bytes = Buffer.from(input.data, 'base64');
  if (bytes.length === 0 || bytes.length > maxBytes) throw new HttpError(400, `${field}${tooLarge}`);
  if (!SIGNATURES[input.mime]?.(bytes)) throw new HttpError(400, `${field}The file is not the image type it claims to be`);
  return { mime: input.mime, data: new Binary(bytes) };
}

/** Sends a stored image so that a browser can only show it: no sniffing, no scripts, no embedding outside the platform's domain. */
export function sendImage(res: ServerResponse, image: { mime: string; bytes: Buffer }, cacheControl: string): void {
  res.writeHead(200, {
    'content-type': image.mime, 'content-length': image.bytes.length, 'cache-control': cacheControl,
    'content-security-policy': "default-src 'none'; sandbox", 'x-content-type-options': 'nosniff', 'cross-origin-resource-policy': 'same-site',
  });
  res.end(image.bytes);
}
