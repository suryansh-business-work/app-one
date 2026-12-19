/** Photos of people: where one is served, and making a small square of a picture someone chose. */
import { hrApi } from '../api.ts';

/** `version` is null without a photo; another version is another address, so a new photo shows at once. */
export const photoUrl = (org: string, id: string, version: number | null): string | undefined =>
  version === null ? undefined : `${hrApi(org, `employees/${encodeURIComponent(id)}/photo`)}?v=${version}`;

const SIDE = 256;

/** The middle of a picture as a small JPEG (a data URL). Throws when the file is no picture. */
export async function squareOf(file: File): Promise<string> {
  const picture = await createImageBitmap(file);
  const side = Math.min(picture.width, picture.height);
  const canvas = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE });
  canvas.getContext('2d')!.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
  return canvas.toDataURL('image/jpeg', 0.85);
}
