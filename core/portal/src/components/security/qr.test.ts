/** Reads the drawn code back the way a scanner does, with nothing from the writer but its size. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { eccOf, formatBits, frame, MASKS, path, QR_MAX_BYTES, qrCode } from './qr.ts';

const bit = (grid: boolean[][], row: number, column: number) => (grid[row]?.[column] ? 1 : 0);

function read(grid: boolean[][]): string {
  // The format next to the top left finder, read from its highest bit.
  const places = [...[0, 1, 2, 3, 4, 5, 7, 8].map((c) => [8, c]), ...[7, 5, 4, 3, 2, 1, 0].map((r) => [r, 8])] as Array<[number, number]>;
  const format = places.reduce((value, [r, c]) => value * 2 + bit(grid, r, c), 0) ^ 0x5412;
  assert.equal(format >> 13, 1, 'error level L');
  const mask = (format >> 10) & 7;
  assert.equal(formatBits(mask), format ^ 0x5412);
  const bits = path(frame()).map(([r, c]) => bit(grid, r, c) ^ (MASKS[mask]?.(r, c) ? 1 : 0));
  assert.equal(bits.length, 172 * 8 + 7);
  const words = Array.from({ length: 172 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((value, b) => value * 2 + b, 0));
  const blocks = [0, 1].map((block) => words.filter((_, i) => i % 2 === block));
  for (const block of blocks) assert.deepEqual(eccOf(block), new Array(18).fill(0), 'data with its own check bytes leaves nothing over');
  const data = blocks.flatMap((block) => block.slice(0, 68)).map((word) => word.toString(2).padStart(8, '0')).join('');
  assert.equal(data.slice(0, 4), '0100');
  const length = Number.parseInt(data.slice(4, 12), 2);
  return Buffer.from(Array.from({ length }, (_, i) => Number.parseInt(data.slice(12 + i * 8, 20 + i * 8), 2))).toString('utf8');
}

test('what is drawn reads back, at every length up to the limit', () => {
  for (const text of ['', 'a', 'otpauth://totp/DashApp:asha@acme.com?secret=ABCDEFGHIJKLMNOPQRSTUVWXYZ234567&issuer=DashApp', 'ü'.repeat(60), 'x'.repeat(QR_MAX_BYTES)]) {
    const grid = qrCode(text);
    assert.equal(grid.length, 41);
    assert.ok(grid.every((row) => row.length === 41));
    assert.equal(read(grid), text);
  }
  assert.throws(() => qrCode('x'.repeat(QR_MAX_BYTES + 1)), /Too long/);
});

test('the check bytes and the format are those of the standard', () => {
  // The worked example of ISO/IEC 18004 (version 1-M, "01234567") and two formats from its table.
  assert.deepEqual(eccOf([0x10, 0x20, 0x0c, 0x56, 0x61, 0x80, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11, 0xec, 0x11], 10), [0xa5, 0x24, 0xd4, 0xc1, 0xed, 0x36, 0xc7, 0x87, 0x2c, 0x55]);
  assert.equal(formatBits(0), 0b111011111000100);
  assert.equal(formatBits(4), 0b110011000101111);
});
