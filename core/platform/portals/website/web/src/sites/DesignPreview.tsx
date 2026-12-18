/** A small page drawn with the design system as it is being changed: its colours, fonts and base CSS. */
import { useDebounced } from '@dashapp/platform-ui';
import { useMemo } from 'react';
import type { Design, Font } from '../api.ts';
import { escapeHtml, previewDocument } from './blocks.ts';
import { isColour, tokenName } from './Colour.tsx';

/** Can this go into CSS as it is? What cannot is left out until it is corrected. */
const clean = (s: string) => !/[;{}<>"\\]/.test(s);
const ROLES: Record<string, string> = { heading: '--font-heading', body: '--font-body', accent: '--font-accent' };

/** The stylesheet of the design's Google fonts, as the sites load it. */
export function googleHref(fonts: readonly Font[]): string | null {
  const families = fonts.filter((f) => f.source === 'google' && f.family.trim() && clean(f.family)).map((f) => {
    const weights = [...new Set(f.weights.length ? f.weights : [400])].sort((a, b) => a - b);
    const axes = [...weights.map((w) => `0,${w}`), ...(f.italic ? weights.map((w) => `1,${w}`) : [])];
    return `family=${f.family.trim().replace(/ /g, '+')}:ital,wght@${axes.join(';')}`;
  });
  return families.length ? `https://fonts.googleapis.com/css2?${families.join('&')}&display=swap` : null;
}

/** The design as CSS, the way the server writes it. */
export function designCss(d: Design): string {
  const tokens = d.tokens.filter((t) => t.name.length > 2 && t.value.trim() && clean(t.name + t.value)).map((t) => `${t.name}:${t.value};`);
  const fonts = d.fonts.filter((f) => f.family.trim() && clean(f.family + f.fallback + f.url));
  const faces = fonts.filter((f) => f.source === 'custom' && f.url)
    .map((f) => `@font-face{font-family:"${f.family.trim()}";src:url("${f.url}");font-weight:${f.weights[0] ?? 400};font-style:normal;font-display:swap}`);
  const roles = fonts.filter((f) => ROLES[f.role]).map((f) => `${ROLES[f.role]}:"${f.family.trim()}",${f.fallback.trim() || 'sans-serif'};`);
  return [`:root{${tokens.join('')}${roles.join('')}}`, ...faces, d.baseCss].join('\n');
}

const SAMPLE_CSS = `body{margin:0;padding:24px;font-family:var(--font-body,system-ui,sans-serif);line-height:1.5}h1,h2{font-family:var(--font-heading,inherit);line-height:1.2}
.accent{font-family:var(--font-accent,inherit)}.button{display:inline-block;padding:10px 20px;border-radius:6px;background:var(--color-primary,#1f2933);color:var(--color-on-primary,#fff);text-decoration:none}
.colours{display:flex;flex-wrap:wrap;gap:12px;padding:0;list-style:none;font-size:13px}.colours span{display:block;width:72px;height:48px;border-radius:6px;border:1px solid rgba(127,127,127,.4)}`;

function sample(d: Design): string {
  const colours = d.tokens.filter((t) => isColour(t.value) && clean(t.name)).map((t) => `<li><span style="background:${escapeHtml(t.value)}"></span>${escapeHtml(tokenName(t.name))}</li>`);
  return `<h1>A heading</h1><p>This is how a paragraph reads on your site, with <a href="#">a link</a> and <strong>a strong word</strong>.</p>
<h2>A smaller heading</h2><p class="accent">Words in the accent font.</p><p><a class="button" href="#">A button</a></p>${colours.length ? `<ul class="colours">${colours.join('')}</ul>` : ''}`;
}

export function DesignPreview({ design }: Readonly<{ design: Design }>) {
  const shown = useDebounced(design, 250);
  const html = useMemo(() => previewDocument({
    html: sample(shown), css: '', siteCss: `${SAMPLE_CSS}\n${designCss(shown)}`, fontsHref: googleHref(shown.fonts), fontUrls: shown.fontUrls,
  }), [shown]);
  return <iframe title="Sample page" sandbox="" srcDoc={html} style={{ display: 'block', width: '100%', height: 460, border: 0, background: '#fff' }} />;
}
