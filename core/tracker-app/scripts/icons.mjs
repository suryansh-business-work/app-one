// Draws every icon of the app from DashApp's mark (src/shared/mark.ts): `npm run icons`, then commit the result.
//   packaging/icon.ico   Windows: the program and its installer
//   packaging/icon.icns  macOS
//   packaging/icons/     Linux, one file per size
//   resources/       the window's icon and the tray's, one per state (with a second one for sharp screens)
// Each size is drawn on whole pixels, so that the cells of the mark stay sharp instead of being scaled down.
import { mkdir, writeFile } from 'node:fs/promises';
import { crc32, deflateSync } from 'node:zlib';
import { BARS, CLOUD_ROWS } from '../src/shared/mark.ts';

const TILE = [0x14, 0x12, 0x18];
const INK = [0xf3, 0xf1, 0xf6];
const ACCENT = [0xff, 0x4d, 0x7d];
const GREY = [0x8a, 0x85, 0x94];
const GREEN = [0x2f, 0xd0, 0x7f];
const AMBER = [0xff, 0xcc, 0x66];
const COLS = 16;

/** Distance and size of the cells, in pixels, for each icon size. */
const GRID = { 16: [1, 1], 24: [1, 1], 32: [2, 1], 48: [2, 1], 64: [3, 2], 128: [6, 4], 256: [12, 8], 512: [24, 16], 1024: [48, 32] };

const canvas = (size) => ({ size, px: new Uint8Array(size * size * 4) });

function rect({ size, px }, x, y, width, height, color) {
  for (let row = y; row < y + height; row += 1) for (let col = x; col < x + width; col += 1) px.set([...color, 255], (row * size + col) * 4);
}

/** A tile with round corners; `inset` leaves room around it, as macOS wants. */
function tile(image, inset, radius) {
  const { size, px } = image;
  const half = size / 2 - inset;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [dx, dy] = [x, y].map((at) => Math.max(0, Math.abs(at + 0.5 - size / 2) - (half - radius)));
      const outside = Math.hypot(dx, dy) - radius;
      const opacity = Math.round(255 * Math.min(1, Math.max(0, 0.5 - outside)));
      if (opacity > 0) px.set([...TILE, opacity], (y * size + x) * 4);
    }
  }
}

function mark(image, [pitch, cell], left, top, ink, accent) {
  CLOUD_ROWS.forEach(([first, last], row) => {
    for (let col = first; col <= last; col += 1) rect(image, left + col * pitch, top + row * pitch, cell, cell, ink);
  });
  for (const [row, length] of BARS) rect(image, left, top + row * pitch, length * pitch - (pitch - cell), cell, accent);
}

function appIcon(size, mac = false) {
  const image = canvas(size);
  tile(image, mac ? Math.round(size * 0.09) : 0, size * (mac ? 0.19 : 0.12));
  const [pitch, cell] = mac && size <= 32 ? [1, 1] : GRID[size];
  const width = COLS * pitch - (pitch - cell);
  const height = CLOUD_ROWS.length * pitch - (pitch - cell);
  mark(image, [pitch, cell], Math.floor((size - width) / 2), Math.floor((size - height) / 2), INK, ACCENT);
  return image;
}

/** The mark on its tile with a sign in the corner: a dot records, two bars pause, a square does nothing. */
function trayIcon(state, scale) {
  const image = canvas(16 * scale);
  tile(image, 0, 3 * scale);
  mark(image, [scale, 1 * scale], 0, 2 * scale, state === 'stopped' ? GREY : INK, state === 'stopped' ? GREY : ACCENT);
  const box = (x, y, width, height, color) => rect(image, x * scale, y * scale, width * scale, height * scale, color);
  if (state === 'stopped') box(9, 10, 5, 5, GREY);
  if (state === 'paused') [9, 12].forEach((x) => box(x, 10, 2, 5, AMBER));
  if (state === 'recording') {
    box(9, 11, 5, 3, GREEN);
    box(10, 10, 3, 5, GREEN);
  }
  return image;
}

function png({ size, px }) {
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 6, 0, 0, 0], 8); // 8 bits, red green blue and opacity
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) Buffer.from(px.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** The older form inside an .ico, which the installer's tools want for the small sizes. */
function bmp({ size, px }) {
  const head = Buffer.alloc(40);
  [[40, 0], [size, 4], [size * 2, 8]].forEach(([value, at]) => head.writeInt32LE(value, at));
  head.writeUInt16LE(1, 12);
  head.writeUInt16LE(32, 14);
  const body = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = px.subarray((y * size + x) * 4);
      body.set([b, g, r, a], ((size - 1 - y) * size + x) * 4);
    }
  }
  return Buffer.concat([head, body, Buffer.alloc(Math.ceil(size / 32) * 4 * size)]);
}

function ico(sizes) {
  const images = sizes.map((size) => ({ size, data: size < 256 ? bmp(appIcon(size)) : png(appIcon(size)) }));
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, index) => {
    const at = 6 + 16 * index;
    head.set([size % 256, size % 256], at);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map(({ data }) => data)]);
}

function icns(types) {
  const parts = types.map(([type, size]) => {
    const data = png(appIcon(size, true));
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  });
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(8 + parts.reduce((sum, { length }) => sum + length, 0), 4);
  return Buffer.concat([head, ...parts]);
}

const root = new URL('../', import.meta.url);
const save = (path, data) => writeFile(new URL(path, root), data);
await mkdir(new URL('packaging/icons/', root), { recursive: true });
await mkdir(new URL('resources/', root), { recursive: true });
await save('packaging/icon.ico', ico([16, 24, 32, 48, 64, 128, 256]));
await save('packaging/icon.icns', icns([['ic11', 32], ['ic12', 64], ['ic07', 128], ['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024]]));
for (const size of [16, 24, 32, 48, 64, 128, 256, 512]) await save(`packaging/icons/${size}x${size}.png`, png(appIcon(size)));
await save('resources/icon.png', png(appIcon(256)));
for (const state of ['stopped', 'recording', 'paused']) {
  await save(`resources/tray-${state}.png`, png(trayIcon(state, 1)));
  await save(`resources/tray-${state}@2x.png`, png(trayIcon(state, 2)));
}
process.stdout.write('Drew the icons in packaging/ and resources/\n');
