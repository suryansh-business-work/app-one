import { code128 } from './code128.ts';

/** The bars and gaps as a row of 1 and 0, without the quiet strips. */
function row(text: string): string {
  const { width, bars } = code128(text)!;
  const cells = Array.from({ length: width }, () => '0');
  for (const b of bars) cells.fill('1', b.x, b.x + b.width);
  return cells.slice(10, -10).join('');
}

test('a text becomes start, signs, check and stop', () => {
  // "A" is sign 33: the check is (104 + 33) % 103 = 34.
  expect(row('A')).toBe(['11010010000', '10100011000', '10001011000', '1100011101011'].join(''));
  expect(row('SKU-1')).toHaveLength(11 * 7 + 13);
});

test('every sign is eleven wide and unlike the others', () => {
  const signs = Array.from({ length: 95 }, (_, i) => row(String.fromCharCode(32 + i)).slice(11, 22));
  expect(new Set(signs).size).toBe(95);
  for (const s of signs) expect(s).toMatch(/^1.*0$/);
});

test.each(['', 'é', 'x'.repeat(49)])('%j has no barcode', (text) => expect(code128(text)).toBeNull());
