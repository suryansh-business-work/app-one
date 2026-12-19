import { describe, expect, it } from 'vitest';
import { fileText } from './fileText.ts';

type Bytes = Uint8Array<ArrayBuffer>;
const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
/** One byte for each character. */
const raw = (text: string): Bytes => Uint8Array.from(text, (c) => c.charCodeAt(0));
const latin = (data: Uint8Array) => Array.from(data, (b) => String.fromCharCode(b)).join('');
const pack = async (data: Bytes, format: CompressionFormat): Promise<Bytes> =>
  new Uint8Array(await new Response(
    new ReadableStream<BufferSource>({ start: (to) => { to.enqueue(data); to.close(); } }).pipeThrough(new CompressionStream(format)),
  ).arrayBuffer());

/** A file as the browser hands it over. */
const file = (name: string, data: Bytes): File => {
  const f = new File([data], name);
  Object.defineProperty(f, 'arrayBuffer', { value: () => Promise.resolve(data.slice().buffer) });
  return f;
};
const read = (name: string, data: Bytes | string) => fileText(file(name, typeof data === 'string' ? utf8(data) : data));

/** A zip of `files`; every second one is stored as it is. */
async function zip(files: Record<string, string>): Promise<Bytes> {
  const le = (n: number, bytes: number) => Array.from({ length: bytes }, (_, i) => String.fromCharCode((n >> (8 * i)) & 255)).join('');
  let out = '';
  let list = '';
  let n = 0;
  for (const [name, text] of Object.entries(files)) {
    const method = n % 2 ? 0 : 8;
    const data = latin(method ? await pack(utf8(text), 'deflate-raw') : utf8(text));
    const at = out.length;
    out += `PK\u0003\u0004${le(20, 2)}${le(0, 2)}${le(method, 2)}${le(0, 16)}${le(name.length, 2)}${le(2, 2)}${name}xx${data}`;
    list += `PK\u0001\u0002${le(20, 4)}${le(0, 2)}${le(method, 2)}${le(0, 8)}${le(data.length, 4)}${le(text.length, 4)}${le(name.length, 2)}${le(0, 12)}${le(at, 4)}${name}`;
    n += 1;
  }
  return raw(`${out}${list}PK\u0005\u0006${le(0, 4)}${le(n, 2)}${le(n, 2)}${le(list.length, 4)}${le(out.length, 4)}${le(0, 2)}`);
}

const stream = (dict: string, body: string, length: number | string = body.length) => `<< ${dict} /Length ${length} >>\nstream\r\n${body}\nendstream`;
/** A PDF of numbered objects; the first is the catalog. */
const pdf = (objects: string[], more = '') => raw(`%PDF-1.7\n${objects.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj\n`).join('')}${more}trailer << /Root 1 0 R >>`);
const onePage = (contents: string, fonts = '/F1 << /Type /Font /Subtype /Type1 >>') => [
  '<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [3 0 R] /Count 1 /Resources << /Font << ${fonts} >> >> >>`,
  '<< /Type /Page /Parent 2 0 R /Contents 4 0 R >>', contents,
];

describe('fileText', () => {
  it('reads text files and says what it cannot read', async () => {
    expect(await read('a.txt', '\uFEFFHello \r\n\r\n\r\n\r\nworld\r')).toBe('Hello\n\nworld');
    await expect(read('empty.txt', ' \n')).rejects.toThrow('empty.txt has no text.');
    await expect(read('photo.png', raw('\u0089PNG\r\n\u001a\n\u0000\u0000'))).rejects.toThrow('photo.png is not a file Intel can read');
    await expect(read('old.doc', raw('a\u0000b'))).rejects.toThrow('not a file Intel can read');
    expect(await read('PK.txt', 'PKs of the week')).toBe('PKs of the week'); // starts like a zip and is none
    const big = file('big.pdf', raw('x'));
    Object.defineProperty(big, 'size', { value: 20_000_001 });
    await expect(fileText(big)).rejects.toThrow('larger than 20 MB');
  });

  it('reads Word files', async () => {
    const xml = '<w:document><w:p><w:r><w:t>Notice</w:t><w:tab/><w:t xml:space="preserve"> 90 days &amp; more &#169;&#x41;&odd;</w:t></w:r></w:p>'
      + '<w:p><w:r><w:instrText>PAGE</w:instrText><w:t>One</w:t><w:br w:type="line"/><w:t>Two</w:t></w:r></w:p></w:document>';
    expect(await read('offer.docx', await zip({ 'word/document.xml': xml }))).toBe('Notice\t 90 days & more ©A&odd;\nOne\nTwo');
  });

  it('reads the sheets of Excel files row by row', async () => {
    const data = await zip({
      'xl/workbook.xml': '<workbook/>',
      'xl/sharedStrings.xml': '<sst><si><t>Item</t></si><si><r><t>Price </t></r><r><t>(INR)</t></r></si></sst>',
      'xl/worksheets/sheet10.xml': '<row r="1"><c r="A1"><v>10</v></c></row>',
      'xl/worksheets/sheet2.xml': '<sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>9</v></c></row>'
        + '<row r="2"><c r="A2" t="inlineStr"><is><t>Room</t></is></c><c r="B2"><f>1+1</f><v>2500</v></c></row><row r="3"><c r="A3"/></row></sheetData>',
    });
    expect(await read('prices.xlsx', data)).toBe('Item | Price (INR) |\nRoom | 2500\n\n10');
    // A workbook of numbers only has no list of words.
    expect(await read('n.xlsx', await zip({ 'xl/workbook.xml': '', 'xl/worksheets/sheet1.xml': '<row><c><v>7</v></c></row>' }))).toBe('7');
  });

  it('reads slides in their order', async () => {
    const slide = (text: string) => `<a:p><a:r><a:t>${text}</a:t></a:r></a:p>`;
    const data = await zip({ 'ppt/slides/slide10.xml': slide('Last'), 'ppt/slides/slide2.xml': slide('First'), 'ppt/notes.xml': slide('No') });
    expect(await read('deck.pptx', data)).toBe('First\n\nLast');
    await expect(read('files.zip', await zip({ 'a.txt': 'x' }))).rejects.toThrow('files.zip has no text.');
  });

  it('keeps what comes before a damaged end', async () => {
    const whole = await zip({ 'word/document.xml': `<w:t>${'Many words that go on and on, number after number. '.repeat(3000)}${Array.from({ length: 3000 }, (_, i) => i * 7919).join(' ')}</w:t>` });
    const text = latin(whole);
    const at = Math.floor(text.lastIndexOf('PK\u0001\u0002') * 0.8);
    const broken = raw(`${text.slice(0, at)}${'\u00ff'.repeat(60)}${text.slice(at + 60)}`);
    expect(await read('broken.docx', broken)).toContain('Many words that go on');
  });
});

describe('the text of a PDF', () => {
  it('follows lines, words, escapes and fonts', async () => {
    const drawn = [
      '% a comment', 'BT /F#31 12 Tf 72 700 Td (Notice \\(period\\): 90\\040days) Tj 0 -14 Td [(Ki) 20 (ng) -300 (size) /odd] TJ',
      '40 0 Td (same line) Tj T* <44656C757865> Tj <2> Tj ET', 'BT 1 0 0 1 72 600 Tm (A) Tj 1 0 0 1 90 600 Tm (B) Tj 1 0 0 1 72 580 Tm (C\\\r',
      'D (in) \\q\\r\\n) Tj (next) \' 1 2 (quoted) " ET', 'BI /W 1 /H 1 ID (not text) Tj EI (caf\u00e9 \u0093x\u0094) Tj 3 TJ true',
    ].join('\n');
    expect(await read('a.pdf', pdf(onePage(stream('', drawn))))).toBe(
      'Notice (period): 90 days\nKing size same line\nDeluxe\nA B\nCD (in) q\nnext\nquotedcafé “x”',
    );
  });

  it('reads packed pages, the letters of a font and drawings inside', async () => {
    const z = async (text: string) => latin(await pack(raw(text), 'deflate'));
    const letters = '1 begincodespacerange <0000> <FFFF> endcodespacerange 2 beginbfchar <0001> <0048> <0002> <00660069> endbfchar '
      + '2 beginbfrange <0010> <0012> <0061> <0020> <0021> [<0078> <0079>] endbfrange';
    const contents = await z('/F2 9 Tf <0001000200100011001200200021> Tj <00FF> Tj /F9 9 Tf (x) Tj /F3 9 Tf (zz) Tj /X1 Do /X2 Do /Im Do /None Do');
    const inner = '/F1 9 Tf (inner) Tj /X1 Do';
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 10 0 R 2 0 R 99 0 R] >>',
      '<< /Type /Page /Resources 8 0 R /Contents [4 0 R 5 0 R] >>', stream('/Filter /FlateDecode', contents), stream('/Filter [/FlateDecode]', await z('/F1 9 Tf (end) Tj'), '99 0 R'),
      stream('/Filter /FlateDecode', await z(letters)), '<< /Type /Font /Subtype /Type0 /ToUnicode 6 0 R >>',
      '<< /Font << /F1 << /Subtype /Type1 >> /F2 7 0 R /F3 << /Subtype /Type0 >> >> /XObject << /X1 9 0 R /X2 11 0 R /Im 12 0 R >> >>',
      stream('/Subtype /Form', inner), '<< /Type /Page /Contents 13 0 R >>', stream('/Subtype /Form /Resources << >>', '(own) Tj'), stream('/Subtype /Image /Filter /DCTDecode', 'jpeg'),
      stream('/Filter /LZWDecode', 'unknown'), '5 stream\nodd\nendstream',
    ];
    const text = await read('b.pdf', pdf(objects));
    expect(text.split('\n')[0]).toBe('Hfiabcxyx');
    expect(text.match(/inner/g)).toHaveLength(5);
    expect(text.endsWith('own\nend')).toBe(true);
  });

  it('puts pieces of a word together by the widths of its letters', async () => {
    // "A" is 600 wide, "B" 300: at size 10 that is 6 and 3 units.
    const drawn = [
      'BT /F1 10 Tf 2 0 0 2 100 50 Tm (A) Tj 2 0 0 2 112 50 Tm (B) Tj 2 0 0 2 130 50 Tm (A) Tj 2 0 0 2 10 50 Tm (B) Tj 0 0 0 0 16 50 Tm ET',
      'BT 1 0 0 1 0 20 Tm (A) Tj 6 0 Td (B) Tj 5 0 Td [(A) -500] TJ 11 0 Td (B) Tj 1 Tc 2 Tw (A A) Tj 20 0 Td (B) Tj ET',
      'BT 1 0 0 1 0 5 Tm 0 Tc 0 Tw /F2 10 Tf <0001> Tj 5 0 Td <0002> Tj 6 0 Td <0008> Tj 2.5 0 Td <0009> Tj 10 0 Td <0001> Tj ET',
    ].join('\n');
    const map = stream('', '1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <0001> <0009> <0061> endbfrange');
    const fonts = `/F1 << /Subtype /TrueType /FirstChar 32 /Widths [200 ${'0 '.repeat(32)}600 300] >>` + ' /F2 << /Subtype /Type0 /ToUnicode 5 0 R /DescendantFonts [<< /W [1 [500 600] 7 8 250] >>] >>';
    expect(await read('w.pdf', pdf([...onePage(stream('', drawn), fonts), map]))).toBe('AB A B\nAB A BA AB\nabhia');
  });

  it('reads objects that are kept together in a stream, and the newest version of each', async () => {
    const held = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] >>', '<< /Type /Page /Contents 4 0 R >>'];
    const where = `1 0 2 ${held[0]!.length + 1} 3 ${held[0]!.length + held[1]!.length + 2} 8 9999 `;
    const body = latin(await pack(raw(where + held.join(' ')), 'deflate'));
    const data = raw(`%PDF-1.5\n5 0 obj\n${stream(`/Type /ObjStm /N 3 /First ${where.length} /Filter /FlateDecode`, body)}\nendobj\n4 0 obj\n${stream('', '(old) Tj')}\nendobj\n4 0 obj\n${stream('', '(new) Tj')}\nendobj\n7 0 obj`);
    expect(await read('c.pdf', data)).toBe('new');
  });

  it('copes with a file that breaks off', async () => {
    const cut = onePage('<< >>\nstream\n(words that go on) Tj (and (on');
    const data = latin(pdf(cut));
    expect(await read('cut.pdf', raw(data.slice(0, data.indexOf('(on') + 3)))).toBe('words that go on');
    expect(await read('odd.pdf', pdf(onePage(stream('', '(no end) Tj <48'))))).toBe('no end');
  });

  it('says why there is nothing to read', async () => {
    await expect(read('scan.pdf', pdf(onePage(stream('', '/Im Do'))))).rejects.toThrow('may be a scan');
    await expect(read('none.pdf', raw('%PDF-1.4 nothing'))).rejects.toThrow('may be a scan');
    await expect(read('secret.pdf', pdf(onePage(stream('', '(x) Tj')), 'trailer << /Encrypt 9 0 R >>'))).rejects.toThrow('secret.pdf is protected');
  });
});
