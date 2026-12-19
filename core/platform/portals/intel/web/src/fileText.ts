/**
 * The text of a file a person chose: text files, Word, Excel, PowerPoint and PDF. It is read in the browser, so only the
 * text goes to Intel and never the file.
 */
import { binary, pdfText } from './pdfText.ts';
import { Unreadable } from './unreadable.ts';

export { Unreadable };
/** What a file chooser offers. */
export const READS = '.txt,.md,.csv,.tsv,.json,.log,.docx,.xlsx,.pptx,.pdf';
const MAX_BYTES = 20_000_000;
/** One part of a file may not grow to more than this when it is unpacked. */
const MAX_PLAIN = 50_000_000;

/** Unpacked bytes. A damaged end gives what came before it. */
async function inflate(data: Uint8Array, format: CompressionFormat): Promise<Uint8Array> {
  const source = new ReadableStream<BufferSource>({ start: (to) => { to.enqueue(data as Uint8Array<ArrayBuffer>); to.close(); } });
  const reader = source.pipeThrough(new DecompressionStream(format)).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (let part = await reader.read(); !part.done && size < MAX_PLAIN; part = await reader.read()) {
      parts.push(part.value);
      size += part.value.length;
    }
    await reader.cancel();
  } catch { /* what was read so far */ }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

type Zip = { names: string[]; text: (name: string) => Promise<string> };

/** The files inside a zip, which is what Word, Excel and PowerPoint files are. Null when it is none. */
function unzip(data: Uint8Array): Zip | null {
  const end = binary(data).lastIndexOf('PK\u0005\u0006');
  if (end < 0) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const u16 = (at: number) => view.getUint16(at, true);
  const u32 = (at: number) => view.getUint32(at, true);
  const entries = new Map<string, { method: number; size: number; at: number }>();
  for (let at = u32(end + 16), n = u16(end + 10); n > 0; n -= 1) {
    const name = new TextDecoder().decode(data.subarray(at + 46, at + 46 + u16(at + 28)));
    entries.set(name, { method: u16(at + 10), size: u32(at + 20), at: u32(at + 42) });
    at += 46 + u16(at + 28) + u16(at + 30) + u16(at + 32);
  }
  return {
    names: [...entries.keys()],
    text: async (name) => {
      const e = entries.get(name);
      if (!e) return '';
      const start = e.at + 30 + u16(e.at + 26) + u16(e.at + 28);
      const packed = data.subarray(start, start + e.size);
      return new TextDecoder().decode(e.method === 0 ? packed : await inflate(packed, 'deflate-raw'));
    },
  };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (xml: string) => xml.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, dec?: string, name?: string) => {
  if (name) return ENTITIES[name] ?? all;
  return String.fromCodePoint(Math.min(hex ? Number.parseInt(hex, 16) : Number(dec), 0x10FFFF));
});

/** The words of a document or slide: its text, tabs, and a line for each paragraph. */
const paragraphs = (xml: string) => [...xml.matchAll(/<(?:w|a):t(?: [^>]*)?>([^<]*)<|<w:(tab)\/>|<(?:w|a):(br)\b|<\/(?:w|a):(p)>/g)]
  .map((m) => (m[1] === undefined ? (m[2] ? '\t' : '\n') : decode(m[1]))).join('');

const runs = (xml: string) => [...xml.matchAll(/<t(?: [^>]*)?>([^<]*)</g)].map((m) => decode(m[1]!)).join('');

/** The sheets with a line for each row. */
async function sheets(zip: Zip): Promise<string> {
  const shared = (await zip.text('xl/sharedStrings.xml')).split('<si').slice(1).map(runs);
  const out: string[] = [];
  for (const name of inOrder(zip, /^xl\/worksheets\/sheet(\d+)\.xml$/)) {
    for (const row of (await zip.text(name)).split(/<row\b/).slice(1)) {
      const cells = row.split(/<c\b/).slice(1).map((cell) => {
        const value = /<v>([^<]*)</.exec(cell)?.[1] ?? '';
        return /^[^>]* t="s"/.test(cell) ? shared[Number(value)] ?? '' : runs(cell) || decode(value);
      });
      if (cells.some(Boolean)) out.push(cells.join(' | '));
    }
    out.push('');
  }
  return out.join('\n');
}

/** The files whose names fit, by the number in the name. */
const inOrder = (zip: Zip, pattern: RegExp) => zip.names
  .map((name) => ({ name, n: Number(pattern.exec(name)?.[1] ?? 0) })).filter((f) => f.n > 0).sort((a, b) => a.n - b.n).map((f) => f.name);

async function office(zip: Zip): Promise<string> {
  if (zip.names.includes('word/document.xml')) return paragraphs(await zip.text('word/document.xml'));
  if (zip.names.includes('xl/workbook.xml')) return sheets(zip);
  const slides = await Promise.all(inOrder(zip, /^ppt\/slides\/slide(\d+)\.xml$/).map(zip.text));
  return slides.map(paragraphs).join('\n');
}

async function textOf(name: string, data: Uint8Array): Promise<string> {
  const head = binary(data.subarray(0, 1024));
  if (head.includes('%PDF-')) return pdfText(name, data, (packed) => inflate(packed, 'deflate'));
  const zip = head.startsWith('PK') ? unzip(data) : null;
  if (zip) return office(zip);
  const text = new TextDecoder().decode(data);
  // Pictures and old Office files have bytes no text has.
  if (text.includes('\u0000') || text.includes('\uFFFD')) throw new Unreadable(`${name} is not a file Intel can read. Choose a text, Word, Excel, PowerPoint or PDF file.`);
  return text;
}

/** The text of `file`, or an [`Unreadable`] that says why there is none. */
export async function fileText(file: File): Promise<string> {
  if (file.size > MAX_BYTES) throw new Unreadable(`${file.name} is larger than 20 MB. Choose a smaller file.`);
  const text = await textOf(file.name, new Uint8Array(await file.arrayBuffer()));
  const tidy = text.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!tidy) throw new Unreadable(`${file.name} has no text.`);
  return tidy;
}
