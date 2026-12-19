import { describe, expect, it } from 'vitest';
import { cssProblem, htmlProblem } from './code.ts';
import { colourTokens, isColour, tokenName } from './Colour.tsx';

describe('CSS checks', () => {
  it('lets whole CSS through', () => {
    for (const css of ['', 'a{color:red}', '/* } \n */ a{content:"}\\"";background:url(\'x\')}', '@media print{a{b:c}}', '.a\\:b{}', 'a{content:"x\\\ny"}']) expect(cssProblem(css), css).toBeNull();
  });
  it('names the line of what was left open', () => {
    expect(cssProblem('a{\n}\n/* never')).toBe('Line 3: this comment never ends with */');
    expect(cssProblem('a{\ncontent:"x;\n}')).toBe('Line 2: a quotation mark is never closed');
    expect(cssProblem('/* a\n b */\n}')).toBe('Line 3: there is a } without its {');
    expect(cssProblem('a{}\nb{\nc{}')).toBe('Line 2: the { opened here is never closed');
  });
});

describe('HTML checks', () => {
  it('lets whole HTML through', () => {
    for (const html of ['', '<p>One', '<script>if (a < b) "<!--"</script>', '<!-- <script> -->', '<STYLE>a{}</style>', '<script>"<style>"</script>', '<noscript><style>a{}</style></noscript>']) expect(htmlProblem(html), html).toBeNull();
  });
  it('names the line of what was left open', () => {
    expect(htmlProblem('<p>\n<!-- never')).toBe('Line 2: this comment never ends with -->');
    expect(htmlProblem('\n</script>')).toBe('Line 2: </script> closes nothing');
    expect(htmlProblem('<script src="a"')).toBe('Line 1: the tag <script never ends with >');
    expect(htmlProblem('<b>\n\n<style>a{}')).toBe('Line 3: <style> is never closed');
  });
});

describe('colours', () => {
  it('knows a colour when it sees one', () => {
    for (const c of ['#fff', '#4f46e5', '#4f46e5cc', 'rgb(1 2 3 / 50%)', 'color-mix(in srgb, var(--a) 10%, white)', ' Teal ']) expect(isColour(c), c).toBe(true);
    for (const c of ['8px', '#12', 'var(--a)', 'Inter, sans-serif', '']) expect(isColour(c), c).toBe(false);
  });
  it('reads the colours of a site from its CSS', () => {
    expect(colourTokens('.a{--color-x:red}:root{--color-primary:#4f46e5;--gap:8px;--ink: #111 ;}')).toEqual([['--color-primary', '#4f46e5'], ['--ink', '#111']]);
    expect(tokenName('--color-primary')).toBe('Color primary');
  });
});
