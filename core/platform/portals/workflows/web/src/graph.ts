/** A workflow's drawing as plain data: where things are, what may be connected, and changes with undo. */
import type { Catalog, Config, Drawing, Edge, Kind, KindField, Step } from './api.ts';

export const WIDTH = 210;
export const HEAD = 48;
export const ROW = 22;
export const GRID = 10;

export type Exit = { key: string; label: string };
export type Point = { x: number; y: number };

export const kindOf = (catalog: Catalog, kind: string): Kind | undefined => catalog.kinds.kinds.find((k) => k.kind === kind);
export const fieldsOf = (catalog: Catalog, kind: Kind): KindField[] => (kind.runs ? [...kind.fields, ...catalog.kinds.errorFields] : kind.fields);
export const nameOf = (catalog: Catalog, step: Step): string => step.title.trim() || kindOf(catalog, step.kind)?.label || step.kind;

/** A setting as it is, or its default. */
export const settingOf = (field: KindField, config: Config): unknown => config[field.key] ?? field.default;

type OptionRow = { key?: string; label?: string; when?: string };
export const optionRows = (value: unknown): OptionRow[] => (Array.isArray(value) ? value as OptionRow[] : []);

const EXTRA = [['whenUnsure', 'unsure', 'not sure'], ['whenExpired', 'expired', 'expired'], ['onError', 'error', 'error']];

/** The exits a step has: those of its kind, one per choice, and the ones its settings open. */
export function exitsOf(catalog: Catalog, step: Step): Exit[] {
  const kind = kindOf(catalog, step.kind);
  if (!kind) return [];
  const value = (key: string) => {
    const field = fieldsOf(catalog, kind).find((f) => f.key === key);
    return field && settingOf(field, step.config);
  };
  const own = kind.exits.flatMap((exit) => (exit === '@options'
    ? optionRows(value('options')).map((o) => ({ key: o.key ?? '', label: o.label || o.key || '?' }))
    : [{ key: exit, label: exit === 'each' ? 'each item' : exit }]));
  return [...own, ...EXTRA.filter(([field]) => value(field) === 'branch').map(([, key, label]) => ({ key, label }))];
}

export const heightOf = (exits: readonly Exit[]) => HEAD + exits.length * ROW;
export const inletOf = (step: Point): Point => ({ x: step.x, y: step.y + HEAD / 2 });
export const outletOf = (step: Point, index: number): Point => ({ x: step.x + WIDTH, y: step.y + HEAD + index * ROW + ROW / 2 });

export function curve(a: Point, b: Point): string {
  const bend = Math.max(40, Math.abs(b.x - a.x) / 2);
  return `M ${a.x} ${a.y} C ${a.x + bend} ${a.y}, ${b.x - bend} ${b.y}, ${b.x} ${b.y}`;
}

const snap = (n: number) => Math.round(n / GRID) * GRID;
const same = (a: Edge, b: Edge) => a.from === b.from && a.exit === b.exit && a.to === b.to;
const withStep = (d: Drawing, id: string, change: (s: Step) => Step): Drawing => ({ ...d, nodes: d.nodes.map((n) => (n.id === id ? change(n) : n)) });

export const moved = (d: Drawing, id: string, x: number, y: number) => withStep(d, id, (s) => ({ ...s, x: snap(x), y: snap(y) }));
export const changed = (d: Drawing, id: string, patch: Partial<Step>) => withStep(d, id, (s) => ({ ...s, ...patch }));
export const cut = (d: Drawing, edge: Edge): Drawing => ({ ...d, edges: d.edges.filter((e) => !same(e, edge)) });

/** Every step that can run before `id`, nearest first. */
export function before(d: Drawing, id: string): string[] {
  const seen: string[] = [];
  const todo = [id];
  for (let next = todo.shift(); next !== undefined; next = todo.shift()) {
    for (const e of d.edges) {
      if (e.to === next && !seen.includes(e.from)) {
        seen.push(e.from);
        todo.push(e.from);
      }
    }
  }
  return seen;
}

/** Why `from` cannot lead to `to`, or null. */
export function whyNot(d: Drawing, from: string, to: string): string | null {
  if (d.nodes.some((n) => n.id === to && n.kind === 'start')) return 'Nothing can lead to the start.';
  if (from === to || before(d, from).includes(to)) return 'That would make a circle. Use "For each" to repeat steps.';
  return null;
}

/** `d` with a connection; unchanged when it is there already. */
export function connected(d: Drawing, edge: Edge): Drawing {
  return d.edges.some((e) => same(e, edge)) ? d : { ...d, edges: [...d.edges, edge] };
}

function freeId(d: Drawing, kind: string): string {
  let n = d.nodes.length;
  while (d.nodes.some((s) => s.id === `${kind}_${n}`)) n += 1;
  return `${kind}_${n}`;
}

/** Keeps a new step off the ones already there. */
function freeSpot(d: Drawing, x: number, y: number): Point {
  let spot = { x, y };
  while (d.nodes.some((n) => Math.abs(n.x - spot.x) < WIDTH && Math.abs(n.y - spot.y) < 90)) spot = { x: spot.x, y: spot.y + 110 };
  return spot;
}

/**
 * Adds a step: into the selected connection, else behind the selected step on its first free exit, else behind the last
 * one, unconnected.
 */
export function added(d: Drawing, catalog: Catalog, kind: string, selected: string | null, into: Edge | null): { drawing: Drawing; id: string } {
  const id = freeId(d, kind);
  const step = { id, kind, title: '', config: {} };
  if (into) {
    const [a, b] = [d.nodes.find((n) => n.id === into.from)!, d.nodes.find((n) => n.id === into.to)!];
    const spot = freeSpot(d, snap((a.x + b.x) / 2), snap((a.y + b.y) / 2));
    const next = { ...cut(d, into), nodes: [...d.nodes, { ...step, ...spot }] };
    const out = exitsOf(catalog, { ...step, ...spot })[0];
    const edges = [...next.edges, { ...into, to: id }, ...(out ? [{ from: id, exit: out.key, to: into.to }] : [])];
    return { drawing: { ...next, edges }, id };
  }
  const from = d.nodes.find((n) => n.id === selected) ?? d.nodes[d.nodes.length - 1];
  const exit = exitsOf(catalog, from).find((e) => !d.edges.some((x) => x.from === from.id && x.exit === e.key));
  const spot = freeSpot(d, from.x + 270, from.y);
  const edges = exit ? [...d.edges, { from: from.id, exit: exit.key, to: id }] : d.edges;
  return { drawing: { ...d, nodes: [...d.nodes, { ...step, ...spot }], edges }, id };
}

/** Without the step. What led to it leads on to what followed it, when that was one step. */
export function removed(d: Drawing, id: string): Drawing {
  const after = [...new Set(d.edges.filter((e) => e.from === id).map((e) => e.to))];
  const into = d.edges.filter((e) => e.to === id);
  const bridge = after.length === 1 ? into.map((e) => ({ ...e, to: after[0] })) : [];
  const rest = { ...d, nodes: d.nodes.filter((n) => n.id !== id), edges: d.edges.filter((e) => e.from !== id && e.to !== id) };
  return bridge.reduce(connected, rest);
}

export function copied(d: Drawing, step: Step): { drawing: Drawing; id: string } {
  const id = freeId(d, step.kind);
  return { drawing: { ...d, nodes: [...d.nodes, { ...structuredClone(step), id, ...freeSpot(d, step.x + 30, step.y + 110) }] }, id };
}

/** Columns from the start to the right, like the server's own. */
export function tidied(d: Drawing): Drawing {
  const column = new Map<string, number>();
  const place = (id: string): number => {
    const known = column.get(id);
    if (known !== undefined) return known;
    column.set(id, 0);
    const own = Math.max(-1, ...d.edges.filter((e) => e.to === id).map((e) => place(e.from))) + 1;
    column.set(id, own);
    return own;
  };
  d.nodes.forEach((n) => place(n.id));
  const rows = new Map<number, number>();
  return {
    ...d,
    nodes: d.nodes.map((n) => {
      const col = place(n.id);
      const row = rows.get(col) ?? 0;
      rows.set(col, row + 1);
      return { ...n, x: 60 + col * 270, y: 80 + row * 130 };
    }),
  };
}

/** The steps' bounds. */
export function bounds(d: Drawing, catalog: Catalog) {
  const right = Math.max(...d.nodes.map((n) => n.x + WIDTH));
  const bottom = Math.max(...d.nodes.map((n) => n.y + heightOf(exitsOf(catalog, n))));
  const x = Math.min(...d.nodes.map((n) => n.x));
  const y = Math.min(...d.nodes.map((n) => n.y));
  return { x, y, width: right - x, height: bottom - y };
}

// ---- Undo ----

const KEEP = 100;
export type History = { past: Drawing[]; now: Drawing; future: Drawing[]; tag: string | null };
export const opened = (now: Drawing): History => ({ past: [], now, future: [], tag: null });

/** Changes with the same `tag` in a row (typing in one field) are one step back. */
export function recorded(h: History, next: Drawing, tag: string | null = null): History {
  if (next === h.now) return h;
  const past = tag !== null && tag === h.tag ? h.past : [...h.past, h.now].slice(-KEEP);
  return { past, now: next, future: [], tag };
}
export function undone(h: History): History {
  const last = h.past[h.past.length - 1];
  return last ? { past: h.past.slice(0, -1), now: last, future: [h.now, ...h.future], tag: null } : h;
}
export function redone(h: History): History {
  const [next, ...future] = h.future;
  return next ? { past: [...h.past, h.now], now: next, future, tag: null } : h;
}
