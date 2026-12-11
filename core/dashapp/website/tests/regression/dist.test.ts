// Regression tests on the built site (run `npm run build` first). Each check guards a defect or a standard.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

const dist = join(import.meta.dirname, '../../dist');
const pages = ['index.html', 'privacy.html', '404.html'];
const read = (f: string) => readFileSync(join(dist, f), 'utf8');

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

  it('only the 404 page is noindex', () => {
    expect(read('404.html')).toContain('name="robots" content="noindex"');
    expect(read('index.html')).not.toContain('noindex');
    expect(read('privacy.html')).not.toContain('noindex');
  });

  it('home page has structured data, one h1 and the contact form fields', () => {
    const html = read('index.html');
    const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}');
    expect(ld['@type']).toBe('Organization');
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    for (const f of ['name', 'email', 'company', 'message']) {
      expect(html).toMatch(new RegExp(`<label for="cf-${f}"`));
    }
  });

  it('sitemap lists public pages and robots points to it', () => {
    const sitemaps = readdirSync(dist).filter((f) => f.startsWith('sitemap-') && f !== 'sitemap-index.xml');
    const xml = sitemaps.map(read).join('');
    expect(xml).toContain('https://dashapp.cloud/');
    expect(xml).toContain('https://dashapp.cloud/privacy');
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

  // The page script must stay tiny: three.js is a lazy chunk fetched only when a <dash-scene> nears the viewport.
  it('home page loads boot.js and keeps three.js out of the initial script', () => {
    const html = read('index.html');
    expect(html).toContain('src="/boot.js"');
    expect(existsSync(join(dist, 'boot.js'))).toBe(true);
    const entries = [...html.matchAll(/<script[^>]*type="module"[^>]*src="([^"]+)"/g)].map((m) => m[1] ?? '');
    expect(entries.length).toBeGreaterThan(0);
    for (const src of entries) {
      const code = readFileSync(join(dist, src));
      expect(gzipSync(code).length, `${src} gzip bytes`).toBeLessThan(20_000);
      expect(code.toString('utf8')).not.toContain('WebGLRenderer');
    }
  });

  it('self-hosts the display and body fonts (CSP allows only same-origin fonts)', () => {
    const files = readdirSync(join(dist, '_astro'));
    expect(files.some((f) => /michroma.*\.woff2$/i.test(f))).toBe(true);
    expect(files.some((f) => /inter.*\.woff2$/i.test(f))).toBe(true);
    const css = files.filter((f) => f.endsWith('.css')).map((f) => read(join('_astro', f))).join('\n');
    expect(css).not.toMatch(/url\(\s*["']?https?:/);
  });
});
