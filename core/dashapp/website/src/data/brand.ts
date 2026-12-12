// The dashapp.cloud mark: a cloud of square cells (the dot-matrix chart's cells) with three speed bars.
// Logo.astro draws it inline; public/logo.svg is drawn from the same data, and the tab and home-screen
// icons (public/favicon.svg, favicon.ico, apple-touch-icon.png) come from `npm run favicons`.
// Change the shape here and regenerate them.

/** Cloud cells per row: [first column, last column], on a 16 x 7 grid. */
export const CLOUD_ROWS: readonly (readonly [number, number])[] = [
  [9, 11],
  [8, 12],
  [6, 14],
  [5, 14],
  [4, 15],
  [4, 15],
  [5, 14],
];

/** Speed bars: [row, length in cells], drawn as solid runs from column 0. */
export const BARS: readonly (readonly [number, number])[] = [
  [2, 2],
  [4, 3],
  [6, 2],
];

/** Grid pitch and cell size in viewBox units: 3 and 2 give whole-pixel cells and 1px gaps at 20px tall. */
export const PITCH = 3;
export const CELL = 2;
export const VIEW_W = 16 * PITCH - (PITCH - CELL);
export const VIEW_H = CLOUD_ROWS.length * PITCH - (PITCH - CELL);

export interface Rect { x: number; y: number; w: number; h: number }

export function cloudCells(): Rect[] {
  return CLOUD_ROWS.flatMap(([a, b], r) =>
    Array.from({ length: b - a + 1 }, (_, i) => ({ x: (a + i) * PITCH, y: r * PITCH, w: CELL, h: CELL })),
  );
}

export function barRects(): Rect[] {
  return BARS.map(([r, len]) => ({ x: 0, y: r * PITCH, w: len * PITCH - (PITCH - CELL), h: CELL }));
}

/** One path for a set of rectangles. */
export function rectsPath(rects: readonly Rect[]): string {
  return rects.map((r) => `M${r.x} ${r.y}h${r.w}v${r.h}h-${r.w}Z`).join('');
}
