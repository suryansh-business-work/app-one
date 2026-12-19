import type { Corner } from '../../shared/api.ts';

/** Pixels, four bytes each, row after row. */
export type Bitmap = { data: Buffer; width: number; height: number };

const MARGIN = 16;

/** Copies a small picture into a corner of a larger one; both have the same order of colours. */
export function placeInCorner(screen: Bitmap, photo: Bitmap, corner: Corner): Bitmap {
  const data = Buffer.from(screen.data);
  const left = corner.endsWith('left') ? MARGIN : screen.width - photo.width - MARGIN;
  const top = corner.startsWith('top') ? MARGIN : screen.height - photo.height - MARGIN;
  if (left < 0 || top < 0 || left + photo.width > screen.width || top + photo.height > screen.height) return screen;
  for (let row = 0; row < photo.height; row += 1) {
    photo.data.copy(data, ((top + row) * screen.width + left) * 4, row * photo.width * 4, (row + 1) * photo.width * 4);
  }
  return { ...screen, data };
}
