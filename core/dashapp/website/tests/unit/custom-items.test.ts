import { describe, expect, it } from 'vitest';
import {
  addCustom,
  cleanName,
  CUSTOM_MAX,
  CUSTOM_NAME_MAX,
  encodePick,
  parsePrice,
  parseSaved,
  priceCustom,
  PRICE_MAX,
  readPicks,
  removeCustom,
  SECTIONS,
  storageKey,
  toggleCustom,
  type CustomItem,
} from '../../src/scripts/custom-items';

const item = (name: string, on = true, price: CustomItem['price'] = null): CustomItem => ({ name, on, price });

describe('cleanName', () => {
  it('keeps one line of single spaces, cut to the limit', () => {
    expect(cleanName('  Loyalty \n  points ')).toBe('Loyalty points');
    expect(cleanName('x'.repeat(CUSTOM_NAME_MAX + 5))).toHaveLength(CUSTOM_NAME_MAX);
    expect(cleanName(`${'a'.repeat(CUSTOM_NAME_MAX - 1)} b`)).toBe('a'.repeat(CUSTOM_NAME_MAX - 1));
    expect(cleanName('   ')).toBe('');
    expect(cleanName(42)).toBe('');
  });
});

describe('storageKey', () => {
  it('keeps the key older pages used for features', () => {
    expect(storageKey('features')).toBe('dashapp-custom-features');
    expect(SECTIONS.map(storageKey)).toEqual([
      'dashapp-custom-platforms',
      'dashapp-custom-features',
      'dashapp-custom-modules',
      'dashapp-custom-infra',
    ]);
  });
});

describe('parsePrice', () => {
  it('reads numbers with commas, spaces and up to two decimals', () => {
    expect(parsePrice('5000')).toBe(5000);
    expect(parsePrice('5,000')).toBe(5000);
    expect(parsePrice(' 1 200.50 ')).toBe(1200.5);
    expect(parsePrice(String(PRICE_MAX))).toBe(PRICE_MAX);
  });

  it('is null when empty, undefined when not a usable price', () => {
    expect(parsePrice('')).toBeNull();
    expect(parsePrice('  ')).toBeNull();
    expect(parsePrice(undefined)).toBeNull();
    for (const bad of ['abc', '-5', '0', '0.00', '1.234', '$5', String(PRICE_MAX * 10)]) expect(parsePrice(bad)).toBeUndefined();
  });
});

describe('encodePick and readPicks', () => {
  it('round-trips a name and price', () => {
    const pick = { name: 'Kiosk', price: { amount: 500, currency: 'USD' } };
    expect(readPicks([encodePick(pick)])).toEqual([pick]);
    expect(readPicks([encodePick({ name: 'CDN', price: null })])).toEqual([{ name: 'CDN', price: null }]);
  });

  it('reads bare names, drops bad prices, keeps the first spelling and stops at the limit', () => {
    expect(
      readPicks([
        '  Loyalty   points ',
        'loyalty points',
        '',
        '42',
        'null',
        JSON.stringify({ name: 'A', price: { amount: -1, currency: 'USD' } }),
        JSON.stringify({ name: 'B', price: { amount: 5, currency: 'XYZ' } }),
        JSON.stringify({ name: 'C', price: { amount: PRICE_MAX + 1, currency: 'USD' } }),
        JSON.stringify({ name: 'D', price: 'cheap' }),
      ]),
    ).toEqual([
      { name: 'Loyalty points', price: null },
      // JSON that is not an object is still a name someone typed.
      { name: '42', price: null },
      { name: 'null', price: null },
      { name: 'A', price: null },
      { name: 'B', price: null },
      { name: 'C', price: null },
      { name: 'D', price: null },
    ]);
    const many = Array.from({ length: CUSTOM_MAX + 3 }, (_, i) => `Item ${i}`);
    expect(readPicks(many)).toHaveLength(CUSTOM_MAX);
  });
});

describe('parseSaved', () => {
  it('is empty when missing, unreadable or not a list', () => {
    expect(parseSaved(null)).toEqual([]);
    expect(parseSaved('{')).toEqual([]);
    expect(parseSaved('{"name":"A"}')).toEqual([]);
  });

  it('cleans entries, keeps prices that are valid, and stops at the limit', () => {
    const raw = JSON.stringify([
      { name: ' A ', on: false, price: { amount: 10, currency: 'EUR' } },
      { name: 'a' },
      null,
      { name: '' },
      { name: 'B', price: { amount: 0, currency: 'EUR' } },
    ]);
    expect(parseSaved(raw)).toEqual([item('A', false, { amount: 10, currency: 'EUR' }), item('B')]);
    const many = JSON.stringify(Array.from({ length: CUSTOM_MAX + 2 }, (_, i) => ({ name: `F${i}` })));
    expect(parseSaved(many)).toHaveLength(CUSTOM_MAX);
  });
});

describe('addCustom', () => {
  it('adds a ticked item, with or without a price in the shown currency', () => {
    const r = addCustom('features', [], ' Video  calls ', '1,500', 'INR');
    expect(r).toEqual({
      ok: true,
      list: [item('Video calls', true, { amount: 1500, currency: 'INR' })],
      item: item('Video calls', true, { amount: 1500, currency: 'INR' }),
    });
    const free = addCustom('infra', [], 'CDN', '', 'USD');
    expect(free.ok && free.item.price).toBeNull();
  });

  it('refuses an empty name, a name already listed, a full list and a bad price', () => {
    expect(addCustom('modules', [], '  ', '', 'USD')).toEqual({ ok: false, error: 'Type the module or integration first.', field: 'name' });
    expect(addCustom('platforms', [item('Kiosk')], 'kiosk', '', 'USD')).toEqual({
      ok: false,
      error: '“kiosk” is already on the list.',
      field: 'name',
    });
    expect(addCustom('platforms', [], 'tv', '', 'USD', ['TV'])).toMatchObject({ ok: false, field: 'name' });
    const full = Array.from({ length: CUSTOM_MAX }, (_, i) => item(`F${i}`));
    expect(addCustom('features', full, 'New', '', 'USD')).toEqual({ ok: false, error: `You can add up to ${CUSTOM_MAX} of your own here.`, field: 'name' });
    expect(addCustom('features', [], 'New', 'lots', 'USD')).toEqual({
      ok: false,
      error: 'Type the price as a number, such as 500, or leave it empty.',
      field: 'price',
    });
  });
});

describe('removeCustom, toggleCustom and priceCustom', () => {
  const list = [item('A'), item('B', true, { amount: 5, currency: 'USD' })];

  it('removes and toggles by name, case ignored', () => {
    expect(removeCustom(list, 'a')).toEqual([list[1]]);
    expect(toggleCustom(list, 'b', false)).toEqual([list[0], { ...list[1], on: false }]);
  });

  it('sets, clears or refuses a price', () => {
    expect(priceCustom(list, 'a', '20', 'EUR')).toEqual({
      ok: true,
      list: [item('A', true, { amount: 20, currency: 'EUR' }), list[1]],
      price: { amount: 20, currency: 'EUR' },
    });
    expect(priceCustom(list, 'B', '', 'EUR')).toEqual({ ok: true, list: [list[0], item('B')], price: null });
    expect(priceCustom(list, 'A', 'x', 'EUR')).toEqual({ ok: false, error: 'Type the price as a number, such as 500, or leave it empty.' });
  });
});
