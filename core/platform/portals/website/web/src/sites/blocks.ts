/**
 * The designer's building blocks and the HTML they make. A design is saved as its blocks (to edit again) and as the
 * HTML they render to (what the site serves). Text is escaped; links and images take only safe addresses; a component
 * block is the `<cms-fragment>` placeholder the server swaps for the live component.
 */
export type BlockType = 'heading' | 'text' | 'image' | 'button' | 'list' | 'quote' | 'divider' | 'spacer' | 'html' | 'component';

export type Block = {
  id: string;
  type: BlockType;
  text?: string;
  level?: 1 | 2 | 3;
  src?: string;
  alt?: string;
  href?: string;
  cite?: string;
  size?: number;
  html?: string;
  key?: string;
  className?: string;
};

export const BLOCK_TYPES: ReadonlyArray<readonly [BlockType, string]> = [
  ['heading', 'Heading'], ['text', 'Paragraph'], ['image', 'Image'], ['button', 'Button'], ['list', 'List'], ['quote', 'Quote'],
  ['divider', 'Divider'], ['spacer', 'Spacer'], ['html', 'HTML'], ['component', 'Component'],
];

let counter = 0;
export const newId = () => `b${Date.now().toString(36)}${(counter++).toString(36)}`;

export function newBlock(type: BlockType): Block {
  const id = newId();
  switch (type) {
    case 'heading': return { id, type, text: 'Heading', level: 2 };
    case 'text': return { id, type, text: 'Write something here.' };
    case 'image': return { id, type, src: '', alt: '' };
    case 'button': return { id, type, text: 'Learn more', href: '/' };
    case 'list': return { id, type, text: 'First point\nSecond point' };
    case 'quote': return { id, type, text: 'A quote.', cite: '' };
    case 'spacer': return { id, type, size: 32 };
    case 'html': return { id, type, html: '<div></div>' };
    case 'component': return { id, type, key: '' };
    default: return { id, type };
  }
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const SAFE_HREF = /^(\/\S*|#\S*|https?:\/\/\S+|mailto:\S+|tel:\S+)$/;
// The website's own pictures (`/media/<org>/<id>`) also without https, for a local server.
const SAFE_SRC = /^(\/\S*|https:\/\/\S+|http:\/\/localhost(:\d+)?\/media\/\S+|data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+)$/;
const COMPONENT_KEY = /^[a-z0-9-]+$/;

export const safeHref = (s = '') => (SAFE_HREF.test(s.trim()) ? s.trim() : '#');
export const safeSrc = (s = '') => (SAFE_SRC.test(s.trim()) ? s.trim() : '');
const cls = (b: Block) => (b.className?.trim() ? ` class="${escapeHtml(b.className.trim())}"` : '');
const paragraphs = (s: string) => escapeHtml(s).replace(/\r?\n/g, '<br>');

/** The HTML of one block ('' for an empty image or component). */
export function blockHtml(b: Block): string {
  switch (b.type) {
    case 'heading': {
      const level = b.level ?? 2;
      return `<h${level}${cls(b)}>${escapeHtml(b.text ?? '')}</h${level}>`;
    }
    case 'text': return `<p${cls(b)}>${paragraphs(b.text ?? '')}</p>`;
    case 'image': {
      const src = safeSrc(b.src);
      return src ? `<img${cls(b)} src="${escapeHtml(src)}" alt="${escapeHtml(b.alt ?? '')}" loading="lazy">` : '';
    }
    case 'button': return `<a${cls(b) || ' class="button"'} href="${escapeHtml(safeHref(b.href))}">${escapeHtml(b.text ?? '')}</a>`;
    case 'list': {
      const items = (b.text ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      return `<ul${cls(b)}>${items.map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul>`;
    }
    case 'quote': {
      const cite = b.cite?.trim() ? `<cite>${escapeHtml(b.cite.trim())}</cite>` : '';
      return `<blockquote${cls(b)}><p>${paragraphs(b.text ?? '')}</p>${cite}</blockquote>`;
    }
    case 'divider': return `<hr${cls(b)}>`;
    case 'spacer': return `<div${cls(b)} style="height:${Math.max(0, Math.min(400, Math.round(b.size ?? 32)))}px" aria-hidden="true"></div>`;
    case 'html': return b.html ?? '';
    case 'component': return b.key && COMPONENT_KEY.test(b.key) ? `<cms-fragment data-key="${b.key}"></cms-fragment>` : '';
  }
}

/** The design's HTML: its blocks one after the other. */
export const toHtml = (blocks: Block[]): string => blocks.map(blockHtml).filter(Boolean).join('\n');

const TYPES = new Set(BLOCK_TYPES.map(([t]) => t));

/** The blocks of a saved design; a design saved without blocks (written as HTML) opens as one HTML block. */
export function parseBlocks(saved: string, html = ''): Block[] {
  if (saved.trim()) {
    try {
      const value = JSON.parse(saved) as unknown;
      if (Array.isArray(value)) {
        return value
          .filter((b): b is Block => typeof b === 'object' && b !== null && TYPES.has((b as Block).type))
          .map((b) => ({ ...b, id: typeof b.id === 'string' && b.id ? b.id : newId() }));
      }
    } catch {
      // Not blocks: fall back to the HTML.
    }
  }
  return html.trim() ? [{ id: newId(), type: 'html', html }] : [];
}

/** Moves the block at `from` up (-1) or down (+1); the list is unchanged at either end. */
export function move<T>(list: T[], from: number, by: -1 | 1): T[] {
  const to = from + by;
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  [copy[from], copy[to]] = [copy[to]!, copy[from]!];
  return copy;
}

type Placed = { key: string; html: string; css: string };

/**
 * The preview document: the site's fonts and CSS, the design's CSS, and its HTML with live components put in place.
 * Shown in a sandboxed frame without scripts, so the design's script never runs in the editor.
 */
export function previewDocument({ html, css, siteCss, fontsHref, fontUrls = [], components = [] }: Readonly<{
  html: string; css: string; siteCss: string; fontsHref?: string | null; fontUrls?: string[]; components?: Placed[];
}>): string {
  const byKey = new Map(components.map((c) => [c.key, c]));
  const used: string[] = [];
  const body = html.replace(/<cms-fragment data-key="([a-z0-9-]+)"><\/cms-fragment>/g, (_, key: string) => {
    const c = byKey.get(key);
    if (!c) return `<div style="padding:12px;border:1px dashed #999;color:#666;font:13px sans-serif">Component “${escapeHtml(key)}” is not published</div>`;
    if (!used.includes(key)) used.push(key);
    return c.html;
  });
  const links = [fontsHref, ...fontUrls].filter((u): u is string => !!u && /^https:\/\//.test(u))
    .map((u) => `<link rel="stylesheet" href="${escapeHtml(u)}">`).join('');
  const styles = [siteCss, ...used.map((k) => byKey.get(k)!.css), css].filter((s) => s.trim()).join('\n').replace(/<\/style/gi, '<\\/style');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${links}<style>${styles}</style></head><body>${body}</body></html>`;
}
