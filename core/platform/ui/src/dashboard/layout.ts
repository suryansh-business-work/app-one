/**
 * The arithmetic of a customisable dashboard: a 12-column grid of rows `CELL_HEIGHT` px tall, where each widget has
 * a place (x, y) and a size (w, h) in cells. Pure functions, so the grid component stays small and testable.
 */
export const GRID_COLUMNS = 12;
export const CELL_HEIGHT = 88;
export const GRID_GAP = 16;

export type LayoutItem = { id: string; x: number; y: number; w: number; h: number };
export type SizeLimits = { minW?: number; minH?: number; maxW?: number; maxH?: number };
/** What the grid needs to know about a widget to place it. */
export type WidgetSlot = SizeLimits & { id: string; w: number; h: number };

const MAX_HEIGHT = 12;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** A place that fits the grid and the widget's size limits. */
export function clampItem(item: LayoutItem, limits: SizeLimits = {}, cols = GRID_COLUMNS): LayoutItem {
  const minW = Math.min(limits.minW ?? 1, cols);
  const w = clamp(Math.round(item.w), minW, Math.min(limits.maxW ?? cols, cols));
  const h = clamp(Math.round(item.h), limits.minH ?? 1, limits.maxH ?? MAX_HEIGHT);
  return { id: item.id, w, h, x: clamp(Math.round(item.x), 0, cols - w), y: Math.max(0, Math.round(item.y)) };
}

export const collides = (a: LayoutItem, b: LayoutItem) => a.id !== b.id && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Reading order: top to bottom, then left to right. */
export const byPosition = (a: LayoutItem, b: LayoutItem) => a.y - b.y || a.x - b.x;

/**
 * Every widget pulled up as far as it goes without overlapping one above it. Overlaps in the input are resolved too
 * (a later widget drops below), so any list of places comes out valid. `pinned` keeps one widget where it is.
 */
export function compact(items: readonly LayoutItem[], pinned?: string): LayoutItem[] {
  const placed: LayoutItem[] = [];
  const pin = items.find((i) => i.id === pinned);
  if (pin) placed.push(pin);
  for (const item of [...items].sort(byPosition)) {
    if (item.id === pinned) continue;
    let y = 0;
    for (;;) {
      const at = { ...item, y };
      const hit = placed.find((p) => collides(at, p));
      if (!hit) break;
      y = hit.y + hit.h;
    }
    placed.push({ ...item, y });
  }
  const order = new Map(items.map((item, index) => [item.id, index]));
  return placed.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}

/** Widgets flowed left to right at their default sizes (the layout before anyone customises it). */
export function defaultLayout(slots: readonly WidgetSlot[], cols = GRID_COLUMNS): LayoutItem[] {
  const items: LayoutItem[] = [];
  let x = 0;
  let y = 0;
  let rowHeight = 0;
  for (const slot of slots) {
    const item = clampItem({ id: slot.id, x: 0, y: 0, w: slot.w, h: slot.h }, slot, cols);
    if (x + item.w > cols) { x = 0; y += rowHeight; rowHeight = 0; }
    items.push({ ...item, x, y });
    x += item.w;
    rowHeight = Math.max(rowHeight, item.h);
  }
  return compact(items);
}

/**
 * The layout to show: the saved places of widgets that still exist (clamped to their limits), and widgets that are
 * new since it was saved added at the bottom. No saved layout: the default.
 */
export function resolveLayout(saved: readonly LayoutItem[] | null | undefined, slots: readonly WidgetSlot[], cols = GRID_COLUMNS): LayoutItem[] {
  if (!saved?.length) return defaultLayout(slots, cols);
  const slotOf = new Map(slots.map((s) => [s.id, s]));
  const kept = saved.filter((item) => slotOf.has(item.id)).map((item) => clampItem(item, slotOf.get(item.id), cols));
  const keptIds = new Set(kept.map((k) => k.id));
  const bottom = kept.reduce((max, k) => Math.max(max, k.y + k.h), 0);
  const added = defaultLayout(slots.filter((s) => !keptIds.has(s.id)), cols).map((item) => ({ ...item, y: item.y + bottom }));
  return compact([...kept, ...added]);
}

/** The layout with one widget moved or resized to `next`; others make room below it, then everything settles up. */
export function placeItem(items: readonly LayoutItem[], next: LayoutItem, limits: SizeLimits = {}, cols = GRID_COLUMNS): LayoutItem[] {
  const moved = clampItem(next, limits, cols);
  return compact(items.map((item) => (item.id === moved.id ? moved : item)), moved.id);
}

/** One step of keyboard arranging: move (dx, dy) or resize (dw, dh) by whole cells. */
export function nudge(items: readonly LayoutItem[], id: string, change: Partial<Record<'dx' | 'dy' | 'dw' | 'dh', number>>, limits: SizeLimits = {}, cols = GRID_COLUMNS): LayoutItem[] {
  const item = items.find((i) => i.id === id);
  if (!item) return [...items];
  const { dx = 0, dy = 0, dw = 0, dh = 0 } = change;
  // The grid packs widgets upwards, so a step up or down swaps places with the nearest widget in that direction.
  const sameColumns = (o: LayoutItem) => o.id !== id && o.x < item.x + item.w && item.x < o.x + o.w;
  let y = item.y;
  if (dy < 0) {
    const above = items.filter((o) => sameColumns(o) && o.y < item.y).sort((a, b) => b.y - a.y)[0];
    y = above ? above.y - 1 : item.y - 1;
  } else if (dy > 0) {
    const below = items.filter((o) => sameColumns(o) && o.y > item.y).sort((a, b) => a.y - b.y)[0];
    y = below ? below.y + 1 : item.y + 1;
  }
  return compact(placeItem(items, { ...item, x: item.x + dx, y, w: item.w + dw, h: item.h + dh }, limits, cols));
}

/** A pointer drag of `dxPx`, `dyPx` from where the widget started, in whole cells. */
export function cellsMoved(dxPx: number, dyPx: number, colWidth: number, rowHeight = CELL_HEIGHT + GRID_GAP) {
  return { dx: Math.round(dxPx / Math.max(1, colWidth)), dy: Math.round(dyPx / rowHeight) };
}

/** The layout on a narrower grid (6 columns on tablets, 1 on phones): halved or stacked, in the same reading order. */
export function forColumns(items: readonly LayoutItem[], cols: number): LayoutItem[] {
  if (cols >= GRID_COLUMNS) return [...items];
  const ratio = GRID_COLUMNS / cols;
  const scaled = [...items].sort(byPosition).map((item) => ({
    ...item,
    x: Math.min(cols - 1, Math.floor(item.x / ratio)),
    w: Math.max(1, Math.min(cols, Math.round(item.w / ratio))),
  }));
  return compact(scaled.map((item) => ({ ...item, x: Math.min(item.x, cols - item.w) })));
}

/** Is this a saved layout (from the server or the browser)? */
export function isLayout(value: unknown): value is LayoutItem[] {
  return Array.isArray(value) && value.every((v) => v !== null && typeof v === 'object'
    && typeof (v as LayoutItem).id === 'string' && ['x', 'y', 'w', 'h'].every((k) => Number.isFinite((v as Record<string, unknown>)[k])));
}

/** The bottom edge of the layout, in rows. */
export const layoutRows = (items: readonly LayoutItem[]) => items.reduce((max, i) => Math.max(max, i.y + i.h), 0);
