export type PickedImage = { mime: string; data: string; url: string; name: string };
export type ImageRule = { maxBytes: number; maxSide: number; keepAlpha: boolean };

const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'];
export const IMAGE_ACCEPT = ACCEPTED.join(',');
const MAX_SOURCE_BYTES = 20 * 1024 * 1024;

const bytesOf = (url: string) => Math.ceil(((url.length - url.indexOf(',') - 1) * 3) / 4);

/**
 * Makes a chosen picture fit for the web in the browser: at most `maxSide` pixels and `maxBytes`, encoded again, which
 * also removes what a camera adds (such as the place it was taken). Answers a data: URL, because the page's CSP allows
 * img-src 'self' data: (not blob:).
 */
export async function prepareImage(file: File, rule: ImageRule): Promise<PickedImage> {
  if (!ACCEPTED.includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP image.');
  if (file.size > MAX_SOURCE_BYTES) throw new Error('Choose an image smaller than 20 MB.');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('This file could not be read as an image.');
  });
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Your browser cannot process images.');
  try {
    for (let side = rule.maxSide; side >= 200; side = Math.round(side * 0.7)) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.86, 0.7]) {
        let url = canvas.toDataURL('image/webp', quality);
        // Browsers that cannot write WebP answer a PNG: right for a logo, far too big for a photo.
        if (!url.startsWith('data:image/webp') && !rule.keepAlpha) url = canvas.toDataURL('image/jpeg', quality);
        if (bytesOf(url) <= rule.maxBytes) return { mime: url.slice(5, url.indexOf(';')), data: url.slice(url.indexOf(',') + 1), url, name: file.name };
      }
    }
  } finally {
    bitmap.close();
  }
  throw new Error('This image is too large. Choose a smaller one.');
}
