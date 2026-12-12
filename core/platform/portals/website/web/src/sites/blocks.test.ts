import { describe, expect, it } from 'vitest';
import { blockHtml, move, newBlock, parseBlocks, previewDocument, toHtml, type Block } from './blocks.ts';

const b = (v: Omit<Block, 'id'>): Block => ({ id: 'x', ...v });

describe('blocks', () => {
  it('escapes text and keeps line breaks', () => {
    expect(blockHtml(b({ type: 'heading', text: '<b>Hi</b>', level: 1 }))).toBe('<h1>&lt;b&gt;Hi&lt;/b&gt;</h1>');
    expect(blockHtml(b({ type: 'text', text: 'a\nb & c' }))).toBe('<p>a<br>b &amp; c</p>');
    expect(blockHtml(b({ type: 'list', text: 'one\n\n two ' }))).toBe('<ul><li>one</li><li>two</li></ul>');
    expect(blockHtml(b({ type: 'quote', text: 'q', cite: 'Asha' }))).toBe('<blockquote><p>q</p><cite>Asha</cite></blockquote>');
  });

  it('takes only safe links and images', () => {
    expect(blockHtml(b({ type: 'button', text: 'Go', href: 'javascript:alert(1)' }))).toBe('<a class="button" href="#">Go</a>');
    expect(blockHtml(b({ type: 'button', text: 'Go', href: '/contact', className: 'cta' }))).toBe('<a class="cta" href="/contact">Go</a>');
    expect(blockHtml(b({ type: 'image', src: 'http://insecure/x.png' }))).toBe('');
    expect(blockHtml(b({ type: 'image', src: 'https://cdn/x.png', alt: '"Team"' }))).toBe('<img src="https://cdn/x.png" alt="&quot;Team&quot;" loading="lazy">');
  });

  it('places components by key and bounds spacers', () => {
    expect(blockHtml(b({ type: 'component', key: 'hero' }))).toBe('<cms-fragment data-key="hero"></cms-fragment>');
    expect(blockHtml(b({ type: 'component', key: 'Bad Key' }))).toBe('');
    expect(blockHtml(b({ type: 'spacer', size: 9999 }))).toBe('<div style="height:400px" aria-hidden="true"></div>');
    expect(toHtml([b({ type: 'divider' }), b({ type: 'image', src: '' }), b({ type: 'html', html: '<x-a></x-a>' })])).toBe('<hr>\n<x-a></x-a>');
  });

  it('reads saved blocks, or the HTML of a design without blocks', () => {
    expect(parseBlocks(JSON.stringify([{ id: 'a', type: 'text', text: 'hi' }, { type: 'evil' }]))).toEqual([{ id: 'a', type: 'text', text: 'hi' }]);
    const fromHtml = parseBlocks('not json', '<p>old</p>');
    expect(fromHtml).toHaveLength(1);
    expect(fromHtml[0]).toMatchObject({ type: 'html', html: '<p>old</p>' });
    expect(parseBlocks('', '')).toEqual([]);
    expect(newBlock('heading')).toMatchObject({ type: 'heading', level: 2 });
  });

  it('moves within the list only', () => {
    expect(move([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    const list = [1, 2];
    expect(move(list, 0, -1)).toBe(list);
  });

  it('previews with the site css and live components, without scripts', () => {
    const doc = previewDocument({
      html: '<cms-fragment data-key="hero"></cms-fragment><cms-fragment data-key="gone"></cms-fragment>', css: 'p{}', siteCss: ':root{}',
      fontsHref: 'https://fonts.googleapis.com/css2?family=Inter', components: [{ key: 'hero', html: '<section>Hero</section>', css: '.hero{}' }],
    });
    expect(doc).toContain('<section>Hero</section>');
    expect(doc).toContain('Component “gone” is not published');
    expect(doc).toContain('<style>:root{}\n.hero{}\np{}</style>');
    expect(doc).toContain('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">');
    expect(doc).not.toContain('<script');
  });
});
