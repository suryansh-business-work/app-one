import type { EmotionCache, SerializedStyles } from '@emotion/react';

/** `margin-left` ↔ `margin-right`, `left` ↔ `right`, `border-top-left-radius` ↔ `border-top-right-radius`. */
const swapSides = (text: string) => text.replace(/left|right/g, (side) => (side === 'left' ? 'right' : 'left'));

/** Splits at spaces outside brackets: `0 calc(1px + 2px) 0 4px` is four values. */
function values(text: string): string[] {
  const out = [''];
  let depth = 0;
  for (const c of text.trim()) {
    if (c === '(') depth += 1;
    if (c === ')') depth -= 1;
    if (/\s/.test(c) && depth === 0) {
      if (out.at(-1)) out.push('');
    } else out[out.length - 1] += c;
  }
  return out;
}

function flipValue(property: string, value: string): string {
  const important = /\s*!important\s*$/.exec(value)?.[0] ?? '';
  const plain = important ? value.slice(0, -important.length) : value;
  if (/^(text-align|float|clear)$/.test(property)) return swapSides(value);
  if (/^(margin|padding|inset|border-(width|style|color)|scroll-(margin|padding))$/.test(property)) {
    const v = values(plain);
    return v.length === 4 ? `${v[0]} ${v[3]} ${v[2]} ${v[1]}${important}` : value;
  }
  if (property === 'border-radius' && !plain.includes('/')) {
    // Corners go clockwise from the top left: the top two change places, and the bottom two.
    const [a, b, c, d] = values(plain);
    if (b === undefined) return value;
    return `${b} ${a} ${d ?? b} ${c ?? a}${important}`;
  }
  return value;
}

const PHYSICAL = /^(left|right|((scroll-)?(margin|padding)|border)-(left|right)(-\w+)?|border-(top|bottom)-(left|right)-radius)$/;

/** Every declaration of `css` for a page written from right to left. */
export function flipCss(css: string): string {
  return css.replace(/(^|[;{\s])([a-z-]+)(\s*:\s*)([^;{}]+)(?=[;}]|$)/g, (whole, before: string, property: string, colon: string, value: string) => {
    const name = PHYSICAL.test(property) ? swapSides(property) : property;
    const flipped = flipValue(property, value);
    return name === property && flipped === value ? whole : `${before}${name}${colon}${flipped}`;
  });
}

const made = new WeakMap<EmotionCache, EmotionCache>();

/**
 * Emotion's cache for a page written from right to left: the same styles, with left and right changed over. The
 * class names start with `rtl-`, so both directions can be on a page while it changes.
 */
export function rtlCache(base: EmotionCache): EmotionCache {
  const known = made.get(base);
  if (known) return known;
  const flipped = new Map<string, SerializedStyles>();
  const cache: EmotionCache = {
    ...base,
    key: 'rtl',
    inserted: {},
    registered: {},
    insert(selector, serialized, sheet, shouldCache) {
      let styles = flipped.get(serialized.name);
      if (!styles) {
        styles = { ...serialized, name: `${serialized.name}-rtl`, styles: flipCss(serialized.styles) };
        flipped.set(serialized.name, styles);
      }
      base.insert(selector, styles, sheet, shouldCache);
      if (shouldCache) cache.inserted[serialized.name] = true;
    },
  };
  made.set(base, cache);
  return cache;
}
