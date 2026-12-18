import type { EmotionCache, SerializedStyles } from '@emotion/react';
import { describe, expect, it, vi } from 'vitest';
import { flipCss, rtlCache } from './rtl.ts';

describe('flipCss', () => {
  it.each([
    ['margin-left:4px;color:red;', 'margin-right:4px;color:red;'],
    ['left:0;right:auto;', 'right:0;left:auto;'],
    ['border-top-left-radius:4px;', 'border-top-right-radius:4px;'],
    ['border-left:1px solid;border-left-color:red', 'border-right:1px solid;border-right-color:red'],
    ['text-align:left;float:right;', 'text-align:right;float:left;'],
    ['padding:1px 2px 3px 4px;', 'padding:1px 4px 3px 2px;'],
    ['padding:1px 2px;', 'padding:1px 2px;'],
    ['margin:0 calc(1px + 2px) 0 4px !important;', 'margin:0 4px 0 calc(1px + 2px) !important;'],
    ['border-radius:1px 2px 3px 4px;', 'border-radius:2px 1px 4px 3px;'],
    ['border-radius:1px 2px;', 'border-radius:2px 1px 2px 1px;'],
    ['border-radius:4px;', 'border-radius:4px;'],
    ['border-radius:1px 2px / 3px;', 'border-radius:1px 2px / 3px;'],
    ['@media (min-width:600px){padding-left:24px;}', '@media (min-width:600px){padding-right:24px;}'],
  ])('%s', (css, flipped) => expect(flipCss(css)).toBe(flipped));

  it('keeps doubled spaces from becoming values', () => {
    expect(flipCss('margin:1px  2px 3px 4px;')).toBe('margin:1px 4px 3px 2px;');
  });
});

describe('rtlCache', () => {
  it('inserts the flipped styles once under a name of its own', () => {
    const insert = vi.fn();
    const base = { key: 'css', inserted: { old: true }, registered: {}, insert } as unknown as EmotionCache;
    const cache = rtlCache(base);
    expect(rtlCache(base)).toBe(cache);
    expect([cache.key, cache.inserted]).toEqual(['rtl', {}]);
    const styles = { name: 'abc', styles: 'left:0;' } as SerializedStyles;
    const sheet = {} as EmotionCache['sheet'];
    cache.insert('.rtl-abc', styles, sheet, false);
    expect(cache.inserted).toEqual({});
    cache.insert('.rtl-abc', styles, sheet, true);
    expect(cache.inserted).toEqual({ abc: true });
    expect(insert.mock.calls.map((c) => c[1])).toEqual([{ name: 'abc-rtl', styles: 'right:0;' }, { name: 'abc-rtl', styles: 'right:0;' }]);
  });
});
