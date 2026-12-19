/** The text of a PDF, page by page: what its pages draw as letters. A scan draws pictures only, so it has none. */
import { Unreadable } from './unreadable.ts';

type Ref = { ref: number };
type Name = { name: string };
/** A string as its bytes, one character each. */
type Bytes = { bytes: string };
type Dict = Map<string, Value>;
/** A plain string is an operator of a page ("Tj") or a word such as "true". */
type Value = number | string | Ref | Name | Bytes | Dict | Value[];
type Item = { value: Value; data?: Uint8Array };
type Decode = (bytes: string) => string;
/** How a font reads, and how far it moves in thousandths of its size (NaN when it does not say). */
type Font = { letters: Decode; width: (bytes: string) => number };

const isRef = (v: unknown): v is Ref => typeof v === 'object' && v !== null && 'ref' in v;
const nameOf = (v: Value | undefined): string => (typeof v === 'object' && 'name' in v ? v.name : '');
const bytesOf = (v: Value | undefined): string => (typeof v === 'object' && 'bytes' in v ? v.bytes : '');
const ESCAPES: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '\n': '', '\r': '' };

/** Bytes as a string of one character per byte. */
export function binary(data: Uint8Array): string {
  let out = '';
  for (let i = 0; i < data.length; i += 8192) out += String.fromCharCode(...data.subarray(i, i + 8192));
  return out;
}

const hexBytes = (hex: string): string => (hex.length % 2 ? `${hex}0` : hex).replace(/../g, (two) => String.fromCharCode(Number.parseInt(two, 16)));

/** Reads values one after the other, from a file or from what a page draws. */
class Reader {
  constructor(readonly src: string, public at = 0) {}

  /** Moves past `pattern` (sticky) when it is next. */
  take(pattern: RegExp): RegExpExecArray | null {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.src);
    if (found) this.at = pattern.lastIndex;
    return found;
  }

  next(): Value | undefined {
    this.take(/(?:[\0\t\n\f\r ]|%[^\r\n]*)+/y);
    if (this.at >= this.src.length) return undefined;
    const ref = this.take(/(\d+)[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+R(?![A-Za-z])/y);
    if (ref) return { ref: Number(ref[1]) };
    const number = this.take(/[+-]?(?:\d+\.?\d*|\.\d+)/y);
    if (number) return Number(number[0]);
    const name = this.take(/\/([^\0\t\n\f\r ()<>[\]{}/%]*)/y);
    if (name) return { name: name[1]!.replace(/#([0-9A-Fa-f]{2})/g, (_, hex: string) => hexBytes(hex)) };
    if (this.take(/\(/y)) return { bytes: this.literal() };
    if (this.take(/<</y)) return this.dict();
    const hex = this.take(/<([^>]*)>?/y);
    if (hex) return { bytes: hexBytes(hex[1]!.replace(/[^0-9A-Fa-f]/g, '')) };
    if (this.take(/\[/y)) return this.list(']');
    return this.take(/>>|[^\0\t\n\f\r ()<>[\]{}/%]+|[^]/y)![0];
  }

  list(end: string): Value[] {
    const out: Value[] = [];
    for (let v = this.next(); v !== undefined && v !== end; v = this.next()) out.push(v);
    return out;
  }

  dict(): Dict {
    const all = this.list('>>');
    const out: Dict = new Map();
    for (let i = 0; i + 1 < all.length; i += 2) out.set(nameOf(all[i]), all[i + 1]!);
    return out;
  }

  /** "(…)": it may hold pairs of brackets and escapes. */
  literal(): string {
    let out = '';
    for (let open = 1; ;) {
      const c = this.take(/\\([0-7]{1,3}|\r\n|[^])|[^]/y);
      if (!c) return out;
      if (c[1] !== undefined) {
        out += /^[0-7]/.test(c[1]) ? String.fromCharCode(Number.parseInt(c[1], 8) & 255) : c[1] === '\r\n' ? '' : ESCAPES[c[1]] ?? c[1];
        continue;
      }
      if (c[0] === '(') open += 1;
      if (c[0] === ')') open -= 1;
      if (open === 0) return out;
      out += c[0];
    }
  }
}

const wide = (bytes: string): string => {
  let out = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) out += String.fromCharCode(bytes.charCodeAt(i) * 256 + bytes.charCodeAt(i + 1));
  return out;
};
const code = (bytes: string): number => [...bytes].reduce((n, c) => n * 256 + c.charCodeAt(0), 0);

/** The letters a font's own table (`/ToUnicode`) names for its codes. */
function table(src: string): Decode {
  const letters = new Map<number, string>();
  let width = 1;
  const words = new Reader(src);
  let held: Value[] = [];
  for (let v = words.next(); v !== undefined; v = words.next()) {
    if (typeof v !== 'string') { held.push(v); continue; }
    if (v === 'endcodespacerange') width = Math.max(1, bytesOf(held[0]).length);
    if (v === 'endbfchar') for (let i = 0; i + 1 < held.length; i += 2) letters.set(code(bytesOf(held[i])), wide(bytesOf(held[i + 1])));
    if (v === 'endbfrange') {
      for (let i = 0; i + 2 < held.length; i += 3) {
        const from = code(bytesOf(held[i]));
        const to = Math.min(code(bytesOf(held[i + 1])), from + 65_535);
        const first = held[i + 2]!;
        const start = wide(bytesOf(first));
        for (let c = from; c <= to; c += 1) {
          letters.set(c, Array.isArray(first) ? wide(bytesOf(first[c - from])) : start.slice(0, -1) + String.fromCharCode(start.charCodeAt(start.length - 1) + c - from));
        }
      }
    }
    held = [];
  }
  return (bytes) => {
    let out = '';
    for (let i = 0; i < bytes.length; i += width) out += letters.get(code(bytes.slice(i, i + width))) ?? '';
    return out;
  };
}

const western: Decode = (bytes) => new TextDecoder('windows-1252').decode(Uint8Array.from(bytes, (c) => c.charCodeAt(0)));
const PLAIN: Font = { letters: western, width: () => Number.NaN };

/** Where the next letter stands, to tell a new word from the rest of one that is drawn in pieces. */
class Pen {
  size = 1;
  perLetter = 0;
  perSpace = 0;
  private scale = 1;
  private origin = 0;
  private start = 0;
  private drawn = 0;

  draw(font: Font, bytes: string, text: string) {
    this.drawn += (font.width(bytes) / 1000) * this.size + text.length * this.perLetter + (text.split(' ').length - 1) * this.perSpace;
  }

  shift(thousandths: number) { this.drawn -= (thousandths / 1000) * this.size; }

  /** Moves along the line. True when there is room for a space, or no telling. */
  private go(move: () => void): boolean {
    const x = this.origin + (this.start + this.drawn) * this.scale;
    move();
    this.drawn = 0;
    const room = (this.origin + this.start * this.scale - x) / (this.size * Math.abs(this.scale));
    return !(room > -1 && room < 0.15);
  }

  by(x: number): boolean { return this.go(() => { this.start += x; }); }

  to(scale: number, x: number): boolean {
    return this.go(() => { this.origin = x; this.start = 0; this.scale = scale || 1; });
  }
}

class Pdf {
  readonly items = new Map<number, Item>();
  readonly fonts = new Map<Value, Font>();

  constructor(readonly inflate: (data: Uint8Array) => Promise<Uint8Array>) {}

  /** What a reference stands for. */
  item(v: Value | undefined): Item | undefined {
    return isRef(v) ? this.items.get(v.ref) : v === undefined ? undefined : { value: v };
  }

  dict(v: Value | undefined): Dict {
    const found = this.item(v)?.value;
    return found instanceof Map ? found : new Map();
  }

  list(v: Value | undefined): Value[] {
    const found = this.item(v)?.value;
    return Array.isArray(found) ? found : found === undefined ? [] : [found];
  }

  async stream(item: Item | undefined): Promise<string> {
    if (!item?.data) return '';
    let { data } = item;
    for (const filter of this.list(this.dict(item.value).get('Filter'))) {
      if (nameOf(filter) !== 'FlateDecode') return '';
      data = await this.inflate(data);
    }
    return binary(data);
  }

  async read(data: Uint8Array, src: string): Promise<void> {
    const start = /(\d+)[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+obj(?![A-Za-z])/g;
    for (let found = start.exec(src); found; found = start.exec(src)) {
      const r = new Reader(src, start.lastIndex);
      const value = r.next() ?? '';
      const item: Item = { value };
      r.take(/[\0\t\n\f\r ]+/y);
      if (r.take(/stream\r?\n?/y)) {
        const said = value instanceof Map ? value.get('Length') : undefined;
        const fits = typeof said === 'number' && /^\s*endstream/.test(src.slice(r.at + said, r.at + said + 20));
        const end = fits ? r.at + said : src.indexOf('endstream', r.at);
        item.data = data.subarray(r.at, end < 0 ? data.length : end);
        r.at += item.data.length;
      }
      this.items.set(Number(found[1]), item);
      start.lastIndex = r.at;
    }
    for (const item of [...this.items.values()]) {
      const d = this.dict(item.value);
      if (nameOf(d.get('Type')) !== 'ObjStm') continue;
      const held = await this.stream(item);
      const first = Number(d.get('First'));
      const numbers = new Reader(held.slice(0, first)).list('');
      for (let i = 0; i + 1 < numbers.length; i += 2) {
        this.items.set(Number(numbers[i]), { value: new Reader(held, first + Number(numbers[i + 1])).next() ?? '' });
      }
    }
  }

  async font(v: Value | undefined): Promise<Font> {
    if (v === undefined) return PLAIN;
    const known = this.fonts.get(v);
    if (known) return known;
    const d = this.dict(v);
    const letters = this.item(d.get('ToUnicode'));
    const double = nameOf(d.get('Subtype')) === 'Type0';
    const font: Font = {
      letters: letters ? table(await this.stream(letters)) : double ? () => '' : western,
      width: double ? this.wideWidths(this.dict(this.list(d.get('DescendantFonts'))[0])) : this.widths(d),
    };
    this.fonts.set(v, font);
    return font;
  }

  widths(d: Dict): Font['width'] {
    const all = this.list(d.get('Widths'));
    const first = Number(d.get('FirstChar'));
    return (bytes) => [...bytes].reduce((sum, c) => sum + Number(all[code(c) - first]), 0);
  }

  /** Codes of two bytes: `/W [1 [500 600] 7 9 250]` names the widths of 1, 2 and 7 to 9. */
  wideWidths(d: Dict): Font['width'] {
    const named = new Map<number, number>();
    const all = this.list(d.get('W'));
    for (let i = 0; i + 1 < all.length;) {
      const from = Number(all[i]);
      const next = all[i + 1]!;
      if (Array.isArray(next)) {
        next.forEach((w, n) => named.set(from + n, Number(w)));
        i += 2;
      } else {
        for (let c = from; c <= Math.min(Number(next), 65_535); c += 1) named.set(c, Number(all[i + 2]));
        i += 3;
      }
    }
    const other = Number(d.get('DW') ?? 1000);
    return (bytes) => {
      let sum = 0;
      for (let i = 0; i < bytes.length; i += 2) sum += named.get(code(bytes.slice(i, i + 2))) ?? other;
      return sum;
    };
  }

  /** The text `src` draws. `depth`: drawings stand inside drawings. */
  async draw(src: string, resources: Dict, depth = 0): Promise<string> {
    const r = new Reader(src);
    let out = '';
    let line = Number.NaN;
    let font = PLAIN;
    const pen = new Pen();
    let held: Value[] = [];
    const gap = (mark: ' ' | '\n') => { if (out && !(mark === ' ' ? /\s$/ : /\n$/).test(out)) out += mark; };
    const show = (part: Value | undefined) => {
      const bytes = bytesOf(part);
      const text = font.letters(bytes);
      out += text;
      pen.draw(font, bytes, text);
    };
    for (let v = r.next(); v !== undefined; v = r.next()) {
      if (typeof v !== 'string') { held.push(v); continue; }
      const last = held.at(-1);
      switch (v) {
        case 'Tf': font = await this.font(this.dict(resources.get('Font')).get(nameOf(held[0]))); pen.size = Number(last); break;
        case 'Tc': pen.perLetter = Number(last); break;
        case 'Tw': pen.perSpace = Number(last); break;
        case 'Td': case 'TD': {
          const apart = pen.by(Number(held[0]));
          if (last !== 0) gap('\n');
          else if (apart) gap(' ');
          break;
        }
        case 'Tm': {
          const apart = pen.to(Number(held[0]), Number(held[4]));
          if (last !== line) gap('\n');
          else if (apart) gap(' ');
          line = Number(last);
          break;
        }
        case 'T*': gap('\n'); break;
        case "'": case '"': gap('\n'); show(last); break;
        case 'Tj': show(last); break;
        case 'TJ':
          for (const part of this.list(last)) {
            if (typeof part === 'number') { pen.shift(part); if (part < -200) gap(' '); } else show(part);
          }
          break;
        case 'ID': r.take(/[^]*?\sEI(?![A-Za-z])/y); break;
        case 'Do': {
          const form = this.item(this.dict(resources.get('XObject')).get(nameOf(last)));
          const d = this.dict(form?.value);
          if (nameOf(d.get('Subtype')) === 'Form' && depth < 5) {
            gap('\n');
            out += await this.draw(await this.stream(form), d.has('Resources') ? this.dict(d.get('Resources')) : resources, depth + 1);
            gap('\n');
          }
          break;
        }
      }
      held = [];
    }
    return out;
  }

  /** The pages in order, each with the resources it has or takes from above. */
  async pages(node: Value | undefined, above: Dict, seen: Set<Dict>): Promise<string[]> {
    const d = this.dict(node);
    if (seen.has(d)) return [];
    seen.add(d);
    const resources = d.has('Resources') ? this.dict(d.get('Resources')) : above;
    const out: string[] = [];
    if (d.has('Kids')) {
      for (const kid of this.list(d.get('Kids'))) out.push(...await this.pages(kid, resources, seen));
      return out;
    }
    const contents = this.item(d.get('Contents'));
    for (const part of Array.isArray(contents?.value) ? contents.value.map((p) => this.item(p)) : [contents]) out.push(await this.stream(part));
    return [await this.draw(out.join('\n'), resources)];
  }
}

export async function pdfText(name: string, data: Uint8Array, inflate: (data: Uint8Array) => Promise<Uint8Array>): Promise<string> {
  const src = binary(data);
  if (/\/Encrypt[\0\t\n\f\r ]+\d/.test(src)) throw new Unreadable(`${name} is protected. Save a copy without a password and choose that.`);
  const pdf = new Pdf(inflate);
  await pdf.read(data, src);
  const root = [...pdf.items.values()].map((i) => pdf.dict(i.value)).findLast((d) => nameOf(d.get('Type')) === 'Catalog');
  const text = (await pdf.pages(root?.get('Pages'), new Map(), new Set())).join('\n\n');
  if (!text.trim()) throw new Unreadable(`${name} has no text to read: it may be a scan or pictures. Type or copy what matters.`);
  return text;
}
