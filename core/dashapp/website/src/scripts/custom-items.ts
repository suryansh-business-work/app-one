// Items a visitor adds to the /pricing estimate in their own words: platforms, features, modules and integrations,
// and infrastructure. Each may carry a one-time price, typed in the currency shown at the time: a priced item is
// added to the DashApp build price (converted when the currency changes); an item without a price is priced in the
// meeting. Lists are kept in localStorage per section; src/ui/planner.ts draws them. Pure functions, unit-tested.
import { isCurrency } from './currency';

export const SECTIONS = ['platforms', 'features', 'modules', 'infra'] as const;
export type Section = (typeof SECTIONS)[number];

export const CUSTOM_MAX = 10;
export const CUSTOM_NAME_MAX = 60;
/** Larger than any MVP line item in any currency we list (even per Indonesian rupiah or Vietnamese dong). */
export const PRICE_MAX = 1e12;

/** What each section calls one of its items, for labels and messages. */
export const SECTION_NOUN: Record<Section, string> = {
  platforms: 'platform',
  features: 'feature',
  modules: 'module or integration',
  infra: 'infrastructure item',
};

/** Saved per section; the features key predates the other sections, so lists saved before keep working. */
export const storageKey = (section: Section): string => `dashapp-custom-${section}`;

export interface Money {
  amount: number;
  /** ISO 4217 code the amount was typed in. */
  currency: string;
}

export interface CustomItem {
  name: string;
  /** Ticked: part of the estimate. */
  on: boolean;
  /** One-time price, or null: priced in the meeting. */
  price: Money | null;
}

/** What the estimate needs of a ticked item. */
export type CustomPick = Omit<CustomItem, 'on'>;

/** One line, single spaces, at most CUSTOM_NAME_MAX characters; '' when nothing is left. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, CUSTOM_NAME_MAX).trim();
}

const same = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/**
 * A typed price: null when left empty, a number when it reads as one ('5000', '5,000', '1 200.50'), or undefined
 * when it is not a usable price (letters, negative, zero, too large).
 */
export function parsePrice(raw: unknown): number | null | undefined {
  if (typeof raw !== 'string') return null;
  const text = raw.replace(/[\s,]/g, '');
  if (!text) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return undefined;
  const n = Number(text);
  return n > 0 && n <= PRICE_MAX ? n : undefined;
}

function cleanMoney(raw: unknown): Money | null {
  const m = (raw ?? {}) as { amount?: unknown; currency?: unknown };
  return typeof m.amount === 'number' && m.amount > 0 && m.amount <= PRICE_MAX && isCurrency(m.currency)
    ? { amount: m.amount, currency: m.currency }
    : null;
}

/** The value of an item's checkbox: its name and price, so the form alone describes the estimate. */
export function encodePick(item: CustomPick): string {
  return JSON.stringify({ name: item.name, price: item.price });
}

/** The ticked items of one section, from their checkbox values: clean, unique (first spelling wins), at most CUSTOM_MAX. */
export function readPicks(values: readonly unknown[]): CustomPick[] {
  const out: CustomPick[] = [];
  for (const v of values) {
    let data: unknown = v;
    try {
      data = JSON.parse(String(v));
    } catch {
      // A bare name, as older pages sent it.
    }
    const d = (typeof data === 'object' && data !== null ? data : { name: v }) as { name?: unknown; price?: unknown };
    const name = cleanName(d.name);
    if (name && !out.some((p) => same(p.name, name))) out.push({ name, price: cleanMoney(d.price) });
    if (out.length === CUSTOM_MAX) break;
  }
  return out;
}

/** The saved list, or [] when it is missing, unreadable or not a list. Bad entries are dropped. */
export function parseSaved(raw: string | null): CustomItem[] {
  let data: unknown;
  try {
    data = JSON.parse(raw ?? '');
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const list: CustomItem[] = [];
  for (const entry of data as unknown[]) {
    const e = (entry ?? {}) as { name?: unknown; on?: unknown; price?: unknown };
    const name = cleanName(e.name);
    if (!name || list.some((f) => same(f.name, name))) continue;
    list.push({ name, on: e.on !== false, price: cleanMoney(e.price) });
    if (list.length === CUSTOM_MAX) break;
  }
  return list;
}

export type AddResult = { ok: true; list: CustomItem[]; item: CustomItem } | { ok: false; error: string; field: 'name' | 'price' };

/**
 * Adds a ticked item with an optional price in `currency`, unless the name is empty, already listed (here or in
 * `taken`), the list is full, or the price does not read as a number.
 */
export function addCustom(
  section: Section,
  list: readonly CustomItem[],
  rawName: unknown,
  rawPrice: unknown,
  currency: string,
  taken: readonly string[] = [],
): AddResult {
  const noun = SECTION_NOUN[section];
  const name = cleanName(rawName);
  if (!name) return { ok: false, error: `Type the ${noun} first.`, field: 'name' };
  if ([...taken, ...list.map((f) => f.name)].some((n) => same(n, name))) return { ok: false, error: `“${name}” is already on the list.`, field: 'name' };
  if (list.length >= CUSTOM_MAX) return { ok: false, error: `You can add up to ${CUSTOM_MAX} of your own here.`, field: 'name' };
  const amount = parsePrice(rawPrice);
  if (amount === undefined) return { ok: false, error: 'Type the price as a number, such as 500, or leave it empty.', field: 'price' };
  const item: CustomItem = { name, on: true, price: amount === null ? null : { amount, currency } };
  return { ok: true, list: [...list, item], item };
}

export function removeCustom(list: readonly CustomItem[], name: string): CustomItem[] {
  return list.filter((f) => !same(f.name, name));
}

export function toggleCustom(list: readonly CustomItem[], name: string, on: boolean): CustomItem[] {
  return list.map((f) => (same(f.name, name) ? { ...f, on } : f));
}

export type PriceResult = { ok: true; list: CustomItem[]; price: Money | null } | { ok: false; error: string };

/** Sets or clears (empty text) an item's price, typed in `currency`. */
export function priceCustom(list: readonly CustomItem[], name: string, rawPrice: unknown, currency: string): PriceResult {
  const amount = parsePrice(rawPrice);
  if (amount === undefined) return { ok: false, error: 'Type the price as a number, such as 500, or leave it empty.' };
  const price = amount === null ? null : { amount, currency };
  return { ok: true, list: list.map((f) => (same(f.name, name) ? { ...f, price } : f)), price };
}
