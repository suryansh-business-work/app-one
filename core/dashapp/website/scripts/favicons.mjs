// Draws the tab and home-screen icons from the brand mark in src/data/brand.ts:
// public/favicon.svg, public/favicon.ico (16, 32, 48) and public/apple-touch-icon.png (180).
// Run `npm run favicons` after changing the mark and commit the result.
//
// Each size is drawn on whole pixels: the grid pitch and cell size are picked per size, so the cells stay
// sharp instead of being scaled down from the 49-unit logo. The mark sits on a dark square tile, which keeps
// it visible on light and dark browser tabs alike (square corners only, as on the site).
import { writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import { BARS, CLOUD_ROWS } from '../src/data/brand.ts';

const TILE = [0x14, 0x12, 0x18];
const INK = [0xf3, 0xf1, 0xf6];
const ACCENT = [0xff, 0x4d, 0x7d];
const COLS = 16;
const ROWS = CLOUD_ROWS.length;

/** Pitch and cell size in pixels for each icon size. */
const GRID = { 16: [1, 1], 32: [2, 1], 48: [3, 2], 180: [10, 7] };

function draw(size) {
  const [p, c] = GRID[size];
  const w = COLS * p - (p - c);
  const h = ROWS * p - (p - c);
  const ox = Math.floor((size - w) / 2);
  const oy = Math.floor((size - h) / 2);
  const px = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) px.set([...TILE, 255], i * 4);
  const fill = (x, y, rw, rh, rgb) => {
    for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) px.set([...rgb, 255], (yy * size + xx) * 4);
  };
  CLOUD_ROWS.forEach(([a, b], r) => {
    for (let col = a; col <= b; col++) fill(ox + col * p, oy + r * p, c, c, INK);
  });
  for (const [r, len] of BARS) fill(ox, oy + r * p, len * p - (p - c), c, ACCENT);
  return px;
}

function png(size, px) {
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) Buffer.from(px.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** An ICO file holding PNG images, which every current browser reads. */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i;
    head.writeUInt8(size % 256, e);
    head.writeUInt8(size % 256, e + 1);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.data)]);
}

/** The SVG uses the 32px grid, so a 32px tab (a 16px tab at 2x) gets whole-pixel cells. */
function svg() {
  const size = 32;
  const [p, c] = GRID[size];
  const w = COLS * p - (p - c);
  const h = ROWS * p - (p - c);
  const ox = Math.floor((size - w) / 2);
  const oy = Math.floor((size - h) / 2);
  const rect = (x, y, rw, rh) => `M${x} ${y}h${rw}v${rh}h-${rw}Z`;
  const cloud = CLOUD_ROWS.flatMap(([a, b], r) =>
    Array.from({ length: b - a + 1 }, (_, i) => rect(ox + (a + i) * p, oy + r * p, c, c)),
  ).join('');
  const bars = BARS.map(([r, len]) => rect(ox, oy + r * p, len * p - (p - c), c)).join('');
  const hex = (rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">` +
    `<path fill="${hex(TILE)}" d="M0 0h${size}v${size}h-${size}Z"/>` +
    `<path fill="${hex(INK)}" d="${cloud}"/><path fill="${hex(ACCENT)}" d="${bars}"/></svg>\n`
  );
}

const pub = new URL('../public/', import.meta.url);
await writeFile(new URL('favicon.ico', pub), ico([16, 32, 48].map((size) => ({ size, data: png(size, draw(size)) }))));
await writeFile(new URL('apple-touch-icon.png', pub), png(180, draw(180)));
await writeFile(new URL('favicon.svg', pub), svg());
console.log('favicons: wrote public/favicon.svg, public/favicon.ico and public/apple-touch-icon.png');
