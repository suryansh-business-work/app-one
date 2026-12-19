import { describe, expect, it } from 'vitest';
import { blockHtml, canMove, copyOf, dropBlock, duplicate, insert, moveBlock, newBlock, parseBlocks, placeOf, previewDocument, remove, rowsOf, templateBlocks, toHtml, update, withColumns, type Block } from './blocks.ts';
import { keptOptions, LIVE_FIELDS, liveIn, liveTag, shownFields, type LiveKind } from './live.ts';

const text = (id: string): Block => ({ id, type: 'text', text: id });
const box = (id: string, children: Block[], type: Block['type'] = 'section'): Block => ({ id, type, children });
/** The blocks' ids with their boxes: "a [b c]". */
const shape = (blocks: Block[]): string => blocks.map((b) => (b.children ? `${b.id}[${shape(b.children)}]` : b.id)).join(' ');
const page = () => [text('a'), box('s', [text('b'), box('r', [box('c1', [text('c')], 'column'), box('c2', [], 'column')], 'columns'), text('d')]), text('e')];

describe('boxes', () => {
  it('draws sections and columns around their blocks', () => {
    expect(blockHtml(box('s', [text('b')]))).toBe('<section class="cms-section"><div class="cms-inner"><p>b</p></div></section>');
    expect(blockHtml({ ...box('s', []), wide: 'narrow', className: 'hero' })).toBe('<section class="cms-section hero"><div class="cms-inner cms-narrow"></div></section>');
    expect(blockHtml({ ...box('r', [box('c', [text('b')], 'column')], 'columns'), ratio: 'left', middle: true }))
      .toBe('<div class="cms-columns cms-wide-left cms-middle" style="--cms-cols:1"><div><p>b</p></div></div>');
  });

  it('gives a block its look from safe values only', () => {
    const style = { color: '#fff', background: 'var(--color-primary)', align: 'center', padding: 999, width: 600, radius: 8, hide: 'phone' } as const;
    expect(blockHtml({ ...text('x'), style })).toBe(
      '<p class="cms-hide-phone" style="color:#fff;background:var(--color-primary);text-align:center;padding:200px;max-width:600px;margin-left:auto;margin-right:auto;border-radius:8px">x</p>',
    );
    expect(blockHtml({ ...text('x'), style: { color: 'red;position:fixed', background: 'url(x)' } })).toBe('<p>x</p>');
    expect(blockHtml({ id: 'b', type: 'button', text: 'Go', href: '/', style: { hide: 'desktop' } })).toBe('<a class="cms-only-phone button" href="/">Go</a>');
    expect(blockHtml({ id: 's', type: 'spacer', style: { background: '#000' } })).toBe('<div style="height:32px;background:#000" aria-hidden="true"></div>');
  });

  it('adds and takes away columns without losing what is in them', () => {
    const row = newBlock('columns');
    expect(row.children).toHaveLength(2);
    expect(withColumns(row, 4).children).toHaveLength(4);
    const full = box('r', [box('1', [text('a')], 'column'), box('2', [text('b')], 'column'), box('3', [text('c')], 'column')], 'columns');
    expect(shape([withColumns(full, 2)])).toBe('r[1[a] 2[b c]]');
  });

  it('reads nested blocks back, leaving out what it does not know', () => {
    const saved = JSON.stringify([{ id: 's', type: 'section', children: [{ type: 'text', text: 'x' }, { type: 'toString' }, null] }, { id: 'r', type: 'columns' }]);
    const [section, row] = parseBlocks(saved);
    expect(section!.children).toHaveLength(1);
    expect(section!.children![0]!.id).toMatch(/^b/);
    expect(row!.children).toEqual([]);
  });
});

describe('moving through the tree', () => {
  const after = (id: string, way: Parameters<typeof moveBlock>[2], blocks = page()) => shape(moveBlock(blocks, id, way));

  it('moves up and down, and from column to column', () => {
    expect(after('e', 'up')).toBe('a e s[b r[c1[c] c2[]] d]');
    expect(after('b', 'down')).toBe('a s[r[c1[c] c2[]] b d] e');
    expect(after('c', 'down')).toBe('a s[b r[c1[] c2[c]] d] e');
    const right = moveBlock(page(), 'c', 'down');
    expect(after('c', 'up', right)).toBe('a s[b r[c1[c] c2[]] d] e');
    expect(after('c1', 'down')).toBe('a s[b r[c2[] c1[c]] d] e');
    const blocks = page();
    for (const [id, way] of [['a', 'up'], ['e', 'down'], ['b', 'up'], ['c', 'up'], ['gone', 'up']] as const) expect(moveBlock(blocks, id, way)).toBe(blocks);
    expect(canMove(blocks, 'gone', 'up')).toBe(false);
  });

  it('goes into the box above and out again', () => {
    expect(after('e', 'in')).toBe('a s[b r[c1[c] c2[]] d e]');
    expect(after('d', 'in')).toBe('a s[b r[c1[c] c2[d]]] e');
    expect(after('b', 'out')).toBe('a s[r[c1[c] c2[]] d] b e');
    expect(after('c', 'out')).toBe('a s[b r[c1[] c2[]] c d] e');
    expect(shape(moveBlock([box('r', [box('c1', [text('c')], 'column')], 'columns'), text('z')], 'c', 'out'))).toBe('r[c1[]] c z');
    for (const [id, way] of [['a', 'in'], ['b', 'in'], ['c2', 'in'], ['c2', 'out'], ['a', 'out']] as const) expect(canMove(page(), id, way)).toBe(false);
    expect(canMove([text('a'), text('b')], 'b', 'in')).toBe(false);
    expect(canMove([box('r', [], 'columns'), text('b')], 'b', 'in')).toBe(false);
  });

  it('drops a block before, after or into another', () => {
    const drop = (id: string, on: string, spot: Parameters<typeof dropBlock>[3]) => shape(dropBlock(page(), id, on, spot));
    expect(drop('e', 'b', 'before')).toBe('a s[e b r[c1[c] c2[]] d]');
    expect(drop('a', 'd', 'after')).toBe('s[b r[c1[c] c2[]] d a] e');
    expect(drop('d', 'c2', 'inside')).toBe('a s[b r[c1[c] c2[d]]] e');
    expect(drop('c1', 'c2', 'after')).toBe('a s[b r[c2[] c1[c]] d] e');
    const blocks = page();
    for (const [id, on, spot] of [['s', 'c', 'after'], ['a', 'b', 'inside'], ['a', 'c1', 'before'], ['c1', 'a', 'after'], ['gone', 'a', 'after'], ['a', 'gone', 'after']] as const) expect(dropBlock(blocks, id, on, spot)).toBe(blocks);
  });

  it('puts a new block where the person is working', () => {
    const add = (chosen: string | null, type: Block['type'] = 'text') => shape(insert(page(), { id: 'new', type }, chosen));
    expect(add(null)).toBe('a s[b r[c1[c] c2[]] d] e new');
    expect(add('a')).toBe('a new s[b r[c1[c] c2[]] d] e');
    expect(add('b')).toBe('a s[b new r[c1[c] c2[]] d] e');
    expect(add('s')).toBe('a s[b r[c1[c] c2[]] d new] e');
    expect(add('r')).toBe('a s[b r[c1[c] c2[new]] d] e');
    expect(add('r', 'columns')).toBe('a s[b r[c1[c] c2[]] new d] e');
  });

  it('changes, copies and removes a block inside others', () => {
    expect(toHtml(update(page(), 'c', (b) => ({ ...b, text: 'New' })))).toContain('<p>New</p>');
    expect(shape(remove(page(), 'c'))).toBe('a s[b r[c1[] c2[]] d] e');
    const copy = copyOf(page()[1]!);
    expect(new Set(rowsOf([copy, ...page()]).map((r) => r.block.id)).size).toBe(16);
    expect(shape(duplicate(page(), 'b', { ...text('b2') }))).toBe('a s[b b2 r[c1[c] c2[]] d] e');
    expect(shape(duplicate(page(), 'a', { ...text('a2') }))).toBe('a a2 s[b r[c1[c] c2[]] d] e');
    expect(placeOf(page(), 'c')).toBe('Paragraph, 1 of 1 in column');
    expect(placeOf(page(), 's')).toBe('Section, 2 of 3');
  });
});

describe('live blocks', () => {
  it('writes only the options that change something', () => {
    expect(liveTag('posts', { source: 'blog', count: 5, layout: 'list', columns: 2, picture: false, empty: 'Say "hi"' }))
      .toBe('<cms-live data-kind="posts" data-options="{&quot;count&quot;:5,&quot;layout&quot;:&quot;list&quot;,&quot;picture&quot;:false,&quot;empty&quot;:&quot;Say \\&quot;hi\\&quot;&quot;}"></cms-live>');
    expect(keptOptions('form', { form: 'newsletter', phone: true, name: true, button: '' })).toEqual({ form: 'newsletter', name: true });
    expect(shownFields('form', {}).map((f) => f.key)).toEqual(['form', 'formType', 'phone', 'company', 'button', 'thanks']);
    expect(shownFields('offers', {}).map((f) => f.key)).toContain('columns');
    expect(shownFields('plans', {}).map((f) => f.key)).toEqual(['url', 'columns', 'benefits', 'table', 'empty']);
    expect(blockHtml({ id: 'x', type: 'pager' })).toBe('<cms-live data-kind="pager" data-options="{}"></cms-live>');
    expect(blockHtml({ ...newBlock('jobs'), className: 'jobs' })).toMatch(/^<div class="jobs"><cms-live data-kind="jobs"/);
  });

  it('finds each different live block once', () => {
    const one = liveTag('posts', { empty: '<none> & "more"' });
    const found = liveIn(`${one}<p></p>${one}<cms-live data-kind="jobs" data-options="broken"></cms-live>`);
    expect(found).toEqual([{ tag: one, kind: 'posts', options: { empty: '<none> & "more"' } }, { tag: expect.any(String), kind: 'jobs', options: {} }]);
  });

  it('shows them in the preview, players as a still', () => {
    const doc = (live: Record<string, string>) => previewDocument({ html: `${liveTag('jobs', {})}<cms-live data-kind="strange" data-options="{}"></cms-live>`, css: '', siteCss: '', live });
    expect(doc({})).toContain('Open jobs: one moment…');
    expect(doc({})).toContain('strange: one moment…');
    expect(doc({ [liveTag('jobs', {})]: '' })).toContain('Open jobs: nothing to show here yet');
    const player = doc({ [liveTag('jobs', {})]: '<div class="cms-video"><iframe src="https://player.vimeo.com/video/1" title="Tour" loading="lazy"></iframe></div>' });
    expect(player).toContain('▶ Tour');
    expect(player).not.toContain('<iframe');
  });

  it('starts a collection’s page with the parts of the standard one', () => {
    const fields = (kind: Parameters<typeof templateBlocks>[0], collection: string) => rowsOf(templateBlocks(kind, collection)).map(({ block: b }) => String(b.options?.field ?? b.options?.form ?? b.type));
    expect(fields('collection-list', 'blog')).toEqual(['section', 'title', 'categories', 'items', 'pager']);
    expect(fields('collection-list', 'newsletter')).toContain('newsletter');
    expect(fields('collection-detail', 'careers')).toEqual(['section', 'back', 'title', 'summary', 'image', 'facts', 'body', 'application']);
    expect(fields('collection-detail', 'products')).toContain('price');
    expect(fields('collection-detail', 'newsroom')).toContain('meta');
    expect(Object.keys(LIVE_FIELDS).every((kind) => newBlock(kind as LiveKind).options)).toBe(true);
  });
});
