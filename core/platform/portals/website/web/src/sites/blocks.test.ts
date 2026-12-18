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
    expect(blockHtml(b({ type: 'image', src: 'http://localhost:10107/media/acme/i1' }))).toContain('src="http://localhost:10107/media/acme/i1"');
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

describe('every block', () => {
  it('starts each type with its defaults', () => {
    expect(newBlock('text')).toMatchObject({ type: 'text', text: 'Write something here.' });
    expect(newBlock('image')).toMatchObject({ type: 'image', src: '', alt: '' });
    expect(newBlock('button')).toMatchObject({ type: 'button', text: 'Learn more', href: '/' });
    expect(newBlock('list')).toMatchObject({ type: 'list', text: 'First point\nSecond point' });
    expect(newBlock('quote')).toMatchObject({ type: 'quote', text: 'A quote.', cite: '' });
    expect(newBlock('spacer')).toMatchObject({ type: 'spacer', size: 32 });
    expect(newBlock('html')).toMatchObject({ type: 'html', html: '<div></div>' });
    expect(newBlock('component')).toMatchObject({ type: 'component', key: '' });
    const divider = newBlock('divider');
    expect(divider.type).toBe('divider');
    expect(Object.keys(divider).sort()).toEqual(['id', 'type']);
  });

  it('draws blocks that have no values yet', () => {
    expect(toHtml([
      b({ type: 'heading' }), b({ type: 'text' }), b({ type: 'image', src: '/team.jpg' }), b({ type: 'button' }), b({ type: 'list' }),
      b({ type: 'quote' }), b({ type: 'spacer' }), b({ type: 'html' }), b({ type: 'component' }),
    ])).toBe([
      '<h2></h2>', '<p></p>', '<img src="/team.jpg" alt="" loading="lazy">', '<a class="button" href="#"></a>', '<ul></ul>',
      '<blockquote><p></p></blockquote>', '<div style="height:32px" aria-hidden="true"></div>',
    ].join('\n'));
  });

  it('gives saved blocks without an id a new one', () => {
    const [block] = parseBlocks(JSON.stringify([{ type: 'divider' }]));
    expect(block!.id).toMatch(/^b/);
  });

  it('adds a component’s CSS once when it is placed twice', () => {
    const doc = previewDocument({
      html: '<cms-fragment data-key="hero"></cms-fragment><cms-fragment data-key="hero"></cms-fragment>', css: '', siteCss: '',
      components: [{ key: 'hero', html: '<section>Hero</section>', css: '.hero{}' }],
    });
    expect(doc).toContain('<section>Hero</section><section>Hero</section>');
    expect(doc).toContain('<style>.hero{}</style>');
  });
});
