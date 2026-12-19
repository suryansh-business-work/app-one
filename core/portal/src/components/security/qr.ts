/**
 * A QR code for the address an authenticator app reads, made in the browser: the key never goes to another service.
 * One size is enough (version 6, error level L, up to 134 bytes), which keeps this small. ISO/IEC 18004.
 */
export const QR_SIZE = 41;
export const QR_MAX_BYTES = 134;
const BLOCKS = 2;
const BLOCK_DATA = 68;
const BLOCK_ECC = 18;
/** Error level L, in the first two bits of the format. */
const LEVEL_L = 0b01;

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  EXP[i + 255] = x;
  LOG[x] = i;
  x = x & 128 ? (x << 1) ^ 0x11d : x << 1;
}
const times = (a: number, b: number) => (a && b ? (EXP[(LOG[a] ?? 0) + (LOG[b] ?? 0)] ?? 0) : 0);

/** The Reed–Solomon remainder of a block. */
export function eccOf(data: readonly number[], count = BLOCK_ECC): number[] {
  let generator = [1];
  for (let i = 0; i < count; i++) {
    const next = [...generator, 0];
    generator.forEach((value, at) => { next[at + 1] = (next[at + 1] ?? 0) ^ times(value, EXP[i] ?? 0); });
    generator = next;
  }
  const rest = [...data, ...new Array<number>(count).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const factor = rest[i] ?? 0;
    generator.forEach((value, at) => { rest[i + at] = (rest[i + at] ?? 0) ^ times(value, factor); });
  }
  return rest.slice(data.length);
}

/** The codewords in the order they are drawn. */
function codewords(text: string): number[] {
  const bytes = [...new TextEncoder().encode(text)];
  if (bytes.length > QR_MAX_BYTES) throw new Error('Too long for this QR code');
  const bits = `0100${bytes.length.toString(2).padStart(8, '0')}${bytes.map((b) => b.toString(2).padStart(8, '0')).join('')}0000`;
  const data = (bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2));
  for (let pad = 0xec; data.length < BLOCKS * BLOCK_DATA; pad ^= 0xec ^ 0x11) data.push(pad);
  const blocks = Array.from({ length: BLOCKS }, (_, i) => data.slice(i * BLOCK_DATA, (i + 1) * BLOCK_DATA));
  const ecc = blocks.map((block) => eccOf(block));
  const weave = (parts: number[][], length: number) => Array.from({ length }, (_, i) => parts.map((part) => part[i] ?? 0)).flat();
  return [...weave(blocks, BLOCK_DATA), ...weave(ecc, BLOCK_ECC)];
}

export const MASKS: ReadonlyArray<(row: number, column: number) => boolean> = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

export function formatBits(mask: number): number {
  const data = (LEVEL_L << 3) | mask;
  let rest = data << 10;
  for (let bit = 14; bit >= 10; bit--) if (rest & (1 << bit)) rest ^= 0x537 << (bit - 10);
  return ((data << 10) | rest) ^ 0x5412;
}

type Grid = Array<Array<boolean | null>>;

/** Finders, timing, the alignment mark and the dark module; null where data goes, false where the format goes. */
export function frame(): Grid {
  const grid: Grid = Array.from({ length: QR_SIZE }, () => new Array<boolean | null>(QR_SIZE).fill(null));
  const put = (row: number, column: number, dark: boolean) => { if (row >= 0 && column >= 0 && row < QR_SIZE && column < QR_SIZE) (grid[row] as Array<boolean | null>)[column] = dark; };
  const last = QR_SIZE - 7;
  for (const [top, left] of [[0, 0], [0, last], [last, 0]] as const) {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        put(top + r, left + c, ring !== 2 && ring !== 4);
      }
    }
  }
  for (let i = 8; i < QR_SIZE - 8; i++) {
    put(6, i, i % 2 === 0);
    put(i, 6, i % 2 === 0);
  }
  for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) put(34 + r, 34 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  for (let i = 0; i < 9; i++) {
    if (i !== 6) { put(8, i, false); put(i, 8, false); }
    if (i < 8) { put(8, QR_SIZE - 1 - i, false); put(QR_SIZE - 1 - i, 8, false); }
  }
  put(QR_SIZE - 8, 8, true);
  return grid;
}

/** The free modules in drawing order: two columns at a time from the right, up and down in turns. */
export function path(grid: Grid): Array<[number, number]> {
  const cells: Array<[number, number]> = [];
  let up = true;
  for (let right = QR_SIZE - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < QR_SIZE; i++) {
      const row = up ? QR_SIZE - 1 - i : i;
      for (const column of [right, right - 1]) if (grid[row]?.[column] === null) cells.push([row, column]);
    }
    up = !up;
  }
  return cells;
}

function writeFormat(grid: boolean[][], mask: number): void {
  const bits = formatBits(mask);
  const put = (row: number, column: number, i: number) => { (grid[row] as boolean[])[column] = ((bits >> i) & 1) === 1; };
  for (let i = 0; i < 15; i++) {
    // Around the top left finder, and split over the other two.
    if (i < 6) put(i, 8, i); else if (i < 8) put(i + 1, 8, i); else if (i === 8) put(8, 7, i); else put(8, 14 - i, i);
    if (i < 8) put(8, QR_SIZE - 1 - i, i); else put(QR_SIZE - 15 + i, 8, i);
  }
}

/** How hard a pattern is to read: long runs and solid squares (rules 1 and 2 of the standard). */
function penalty(grid: boolean[][]): number {
  let score = 0;
  const lines = [...grid, ...grid.map((_, i) => grid.map((row) => row[i] ?? false))];
  for (const line of lines) {
    for (const run of line.map(Number).join('').match(/0+|1+/g) ?? []) if (run.length >= 5) score += run.length - 2;
  }
  for (let r = 1; r < QR_SIZE; r++) {
    for (let c = 1; c < QR_SIZE; c++) {
      const value = grid[r]?.[c];
      if (value === grid[r - 1]?.[c] && value === grid[r]?.[c - 1] && value === grid[r - 1]?.[c - 1]) score += 3;
    }
  }
  return score;
}

/** Rows of modules, true where it is dark. */
export function qrCode(text: string): boolean[][] {
  const bits = codewords(text).map((word) => word.toString(2).padStart(8, '0')).join('');
  const empty = frame();
  const cells = path(empty);
  const drawn = MASKS.map((masked, mask) => {
    const grid = empty.map((row) => row.map(Boolean));
    // The bits left over at the end are zeros, masked like the rest.
    cells.forEach(([r, c], i) => { (grid[r] as boolean[])[c] = (bits[i] === '1') !== masked(r, c); });
    writeFormat(grid, mask);
    return grid;
  });
  return drawn.reduce((best, grid) => (penalty(grid) < penalty(best) ? grid : best));
}
