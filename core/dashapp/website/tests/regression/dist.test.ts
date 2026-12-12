// Regression tests on the built site (run `npm run build` first). Each check guards a defect or a standard.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

const dist = join(import.meta.dirname, '../../dist');
const publicPages = [
  'index.html', 'platform.html', 'mvp-development.html', 'market-validation.html', 'technology.html', 'solutions.html',
  'pricing.html', 'about.html', 'contact.html', 'build-your-mvp.html', 'privacy.html',
];
const pages = [...publicPages, '404.html'];
const read = (f: string) => readFileSync(join(dist, f), 'utf8');
type Node = { '@type': string };
const graph = (html: string): Node[] =>
  JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}')['@graph'] ?? [];

describe('built site', () => {
  it('exists', () => {
    expect(existsSync(dist), 'run npm run build before the regression tests').toBe(true);
  });

  // 2026-12-11: Astro inlined the contact-form script, which the production CSP (script-src 'self') blocks.
  it.each(pages)('%s has no inline executable scripts', (page) => {
    const scripts = [...read(page).matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
    for (const [, attrs, body] of scripts) {
      const isData = /type="application\/ld\+json"/.test(attrs ?? '');
      const isExternal = /\ssrc="/.test(attrs ?? '');
      expect(isData || (isExternal && body?.trim() === ''), `inline script in ${page}: ${attrs}`).toBe(true);
    }
  });

  it.each(pages)('%s has lang, title, description, canonical and viewport', (page) => {
    const html = read(page);
    expect(html).toMatch(/<html lang="en"[\s>]/);
    expect(html).toMatch(/<title>[^<]{5,}<\/title>/);
    expect(html).toMatch(/<meta name="description" content="[^"]{20,}"/);
    expect(html).toMatch(/<link rel="canonical" href="https:\/\/dashapp\.cloud/);
    expect(html).toMatch(/<meta name="viewport"/);
  });

  it.each(pages)('%s has one h1, Open Graph tags and an Organization in its structured data', (page) => {
    const html = read(page);
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html).toMatch(/<meta property="og:title" content="[^"]+"/);
    expect(html).toMatch(/<meta property="og:image" content="https:\/\/dashapp\.cloud\/og\.png"/);
    expect(graph(html).map((n) => n['@type'])).toContain('Organization');
  });

  it('only the 404 page is noindex', () => {
    expect(read('404.html')).toContain('name="robots" content="noindex"');
    for (const page of publicPages) expect(read(page), page).not.toContain('noindex');
  });

  it('the Open Graph image exists at 1200x630', () => {
    const png = readFileSync(join(dist, 'og.png'));
    expect(png.readUInt32BE(16)).toBe(1200);
    expect(png.readUInt32BE(20)).toBe(630);
  });

  it('the contact page has the contact form fields and the spam trap', () => {
    const html = read('contact.html');
    for (const f of ['name', 'email', 'company', 'message']) expect(html).toMatch(new RegExp(`<label for="cf-${f}"`));
    expect(html).toMatch(/<input[^>]*name="website"/);
  });

  it('the pricing page has the meeting form and publishes no prices', () => {
    const html = read('pricing.html');
    expect(html).toContain('id="booking-form"');
    expect(html).toContain('id="book"');
    expect(html).not.toMatch(/[$€£₹]\s?\d/);
  });

  it('the MVP builder has seven steps and the launch time of each platform', () => {
    const html = read('build-your-mvp.html');
    expect(html.match(/\sdata-step="/g)).toHaveLength(7);
    for (const t of ['7 days + 1 day', '7 days + Apple review', '7 days + Google Play review']) expect(html).toContain(t);
  });

  it('the MVP development page carries FAQPage, Service and breadcrumb data', () => {
    const types = graph(read('mvp-development.html')).map((n) => n['@type']);
    expect(types).toEqual(expect.arrayContaining(['FAQPage', 'Service', 'BreadcrumbList']));
  });

  it('sitemap lists every public page and robots points to it', () => {
    const sitemaps = readdirSync(dist).filter((f) => f.startsWith('sitemap-') && f !== 'sitemap-index.xml');
    const xml = sitemaps.map(read).join('');
    for (const page of publicPages) {
      const path = page === 'index.html' ? '' : page.replace('.html', '');
      expect(xml).toContain(`<loc>https://dashapp.cloud/${path}</loc>`);
    }
    expect(xml).not.toContain('404');
    expect(read('robots.txt')).toContain('Sitemap: https://dashapp.cloud/sitemap-index.xml');
  });

  // standards/UI_UX.md: every corner radius is 4px or less.
  it('no stylesheet uses a radius above 4px', () => {
    const css = readdirSync(join(dist, '_astro')).filter((f) => f.endsWith('.css')).map((f) => read(join('_astro', f))).join('\n');
    const radii = [...css.matchAll(/border-radius:\s*([0-9.]+)px/g)].map((m) => Number(m[1]));
    expect(radii.every((r) => r <= 4), `radii: ${radii.join(', ')}`).toBe(true);
    expect(css).toContain('--radius-md:4px');
  });

  // The page script must stay small: only the site's own interaction code. three.js (the home build floor) is a
  // chunk main.ts imports on demand, so it never appears as an entry script.
  it.each(pages)('%s loads boot.js and keeps its module scripts small', (page) => {
    const html = read(page);
    expect(html).toContain('src="/boot.js"');
    expect(existsSync(join(dist, 'boot.js'))).toBe(true);
    const entries = [...html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g)].map((m) => m[1] ?? '');
    expect(entries.length).toBeGreaterThan(0);
    for (const src of entries) {
      expect(gzipSync(readFileSync(join(dist, src))).length, `${src} gzip bytes`).toBeLessThan(12_000);
    }
  });

  it('self-hosts the body font (CSP allows only same-origin fonts)', () => {
    const files = readdirSync(join(dist, '_astro'));
    expect(files.some((f) => /inter.*\.woff2$/i.test(f))).toBe(true);
    const css = files.filter((f) => f.endsWith('.css')).map((f) => read(join('_astro', f))).join('\n');
    expect(css).not.toMatch(/url\(\s*["']?https?:/);
  });

  // 2026-12-12: the home build floor. Its bays are HTML first (reduced motion, no WebGL, screen readers), and the
  // three.js chunk must stay out of every page's entry scripts.
  it('the home page lists all sixteen bays and loads three.js only on demand', () => {
    const html = read('index.html');
    expect(html.match(/class="bay"/g)?.length).toBe(16);
    const entries = [...html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g)].map((m) => read(m[1] ?? ''));
    expect(entries.some((js) => js.includes('WebGLRenderer'))).toBe(false);
    const chunks = readdirSync(join(dist, '_astro')).filter((f) => f.endsWith('.js'));
    expect(chunks.some((f) => read(join('_astro', f)).includes('WebGLRenderer'))).toBe(true);
  });
});
