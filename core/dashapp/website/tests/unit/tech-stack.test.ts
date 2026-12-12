// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bindStack, countLabel, matches, nextIndex } from '../../src/scripts/tech-stack';

describe('matches', () => {
  const all = { query: '', billing: 'all' as const };
  it('matches everything with no query and no billing filter', () => {
    expect(matches('Razorpay Payments', 'vendor', all)).toBe(true);
  });
  it('needs every word, in any case and order', () => {
    expect(matches('Razorpay Payments and refunds', 'vendor', { ...all, query: '  REFUNDS razor ' })).toBe(true);
    expect(matches('Razorpay Payments', 'vendor', { ...all, query: 'razor stripe' })).toBe(false);
  });
  it('filters by billing', () => {
    expect(matches('Nginx', 'free', { query: '', billing: 'free' })).toBe(true);
    expect(matches('Nginx', 'free', { query: '', billing: 'vendor' })).toBe(false);
  });
});

describe('nextIndex', () => {
  it('moves and wraps with arrows, jumps with Home and End', () => {
    expect(nextIndex(0, 'ArrowDown', 3)).toBe(1);
    expect(nextIndex(2, 'ArrowRight', 3)).toBe(0);
    expect(nextIndex(0, 'ArrowUp', 3)).toBe(2);
    expect(nextIndex(1, 'ArrowLeft', 3)).toBe(0);
    expect(nextIndex(2, 'Home', 3)).toBe(0);
    expect(nextIndex(0, 'End', 3)).toBe(2);
    expect(nextIndex(0, 'Enter', 3)).toBeNull();
  });
});

describe('countLabel', () => {
  it('uses the singular for one tool', () => {
    expect(countLabel(1)).toBe('Showing 1 tool');
    expect(countLabel(4)).toBe('Showing 4 tools');
  });
});

describe('bindStack', () => {
  let root: HTMLElement;
  const tab = (id: string) => root.querySelector<HTMLButtonElement>(`[data-cat="${id}"]`)!;
  const panel = (id: string) => root.querySelector<HTMLElement>(`[data-panel="${id}"]`)!;
  const visibleTools = () => [...root.querySelectorAll<HTMLElement>('[data-tool]')].filter((t) => !t.hidden && !t.closest<HTMLElement>('[data-panel]')!.hidden).map((t) => t.dataset.text);

  beforeEach(() => {
    document.body.innerHTML = `
      <section data-stack>
        <input data-search />
        <button data-billing-filter="all"></button><button data-billing-filter="self"></button>
        <p data-count></p>
        <button role="tab" data-cat="all"><span data-n></span></button>
        <button role="tab" data-cat="pay"><span data-n></span></button>
        <button role="tab" data-cat="data"><span data-n></span></button>
        <section data-panel="pay"><div data-tool data-billing="vendor" data-text="Razorpay payments"></div></section>
        <section data-panel="data" id="data">
          <div data-group id="db"><div data-tool data-billing="self" data-text="MongoDB database"></div></div>
          <div data-group id="cache"><div data-tool data-billing="self" data-text="Redis cache"></div></div>
        </section>
        <p data-empty hidden></p>
      </section>`;
    root = document.querySelector<HTMLElement>('[data-stack]')!;
    Element.prototype.scrollIntoView = vi.fn();
  });
  afterEach(() => history.replaceState(null, '', '/'));

  it('opens the category named in the URL hash and ignores unknown hashes', () => {
    history.replaceState(null, '', '/tech-stacks#cache');
    bindStack(root);
    expect(tab('data').getAttribute('aria-selected')).toBe('true');
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    for (const hash of ['#nope', '#', '']) {
      history.replaceState(null, '', `/tech-stacks${hash}`);
      bindStack(root);
    }
    // An id outside any category (the root itself) is ignored too.
    root.id = 'outside';
    history.replaceState(null, '', '/tech-stacks#outside');
    bindStack(root);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('opens the category when the hash changes on the same page', () => {
    bindStack(root);
    expect(tab('data').getAttribute('aria-selected')).not.toBe('true');
    history.replaceState(null, '', '/tech-stacks#db');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(tab('data').getAttribute('aria-selected')).toBe('true');
  });

  it('marks the root live and shows one category when its tab is clicked', () => {
    bindStack(root);
    expect(root.classList.contains('is-live')).toBe(true);
    tab('data').click();
    expect(tab('data').getAttribute('aria-selected')).toBe('true');
    expect(tab('data').tabIndex).toBe(0);
    expect(tab('all').tabIndex).toBe(-1);
    expect(panel('pay').hidden).toBe(true);
    expect(visibleTools()).toEqual(['MongoDB database', 'Redis cache']);
    expect(root.querySelector('[data-count]')!.textContent).toBe('Showing 2 tools');
  });

  it('brings the explorer back into view when a category is picked from further down the page', () => {
    bindStack(root);
    tab('pay').click();
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
    root.getBoundingClientRect = () => ({ top: -500 }) as DOMRect;
    tab('data').click();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ block: 'start' });
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts[0]).toBe(root);
    tab('data').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(tab('pay').getAttribute('aria-selected')).toBe('true');
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it('scrolls to the tool view itself when there is one', () => {
    panel('data').setAttribute('role', 'tabpanel');
    bindStack(root);
    root.getBoundingClientRect = () => ({ top: -10 }) as DOMRect;
    tab('pay').click();
    expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts[0]).toBe(panel('data'));
  });

  it('moves between tabs with the keyboard and ignores other keys', () => {
    bindStack(root);
    tab('all').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(document.activeElement).toBe(tab('pay'));
    expect(visibleTools()).toEqual(['Razorpay payments']);
    tab('pay').dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }));
    expect(tab('pay').getAttribute('aria-selected')).toBe('true');
  });

  it('searches across every category and updates the tab counts', () => {
    bindStack(root);
    tab('pay').click();
    const search = root.querySelector<HTMLInputElement>('[data-search]')!;
    search.value = 'redis';
    search.dispatchEvent(new Event('input'));
    expect(root.querySelector<HTMLElement>('#db')!.hidden).toBe(true);
    expect(root.querySelector<HTMLElement>('#cache')!.hidden).toBe(false);
    expect(tab('all').getAttribute('aria-selected')).toBe('true');
    expect(visibleTools()).toEqual(['Redis cache']);
    expect(tab('all').textContent).toBe('1');
    expect(tab('pay').textContent).toBe('0');
    expect(root.querySelector('[data-count]')!.textContent).toBe('Showing 1 tool');
  });

  it('keeps the chosen category when the search is cleared', () => {
    const apply = bindStack(root);
    apply({ cat: 'data', query: 'x' });
    const search = root.querySelector<HTMLInputElement>('[data-search]')!;
    search.value = ' ';
    search.dispatchEvent(new Event('input'));
    expect(tab('data').getAttribute('aria-selected')).toBe('true');
    expect(visibleTools()).toHaveLength(2);
  });

  it('filters by billing and shows the empty message when nothing is left', () => {
    bindStack(root);
    root.querySelector<HTMLButtonElement>('[data-billing-filter="self"]')!.click();
    expect(root.querySelector('[data-billing-filter="self"]')!.getAttribute('aria-pressed')).toBe('true');
    expect(root.classList.contains('is-filtering')).toBe(true);
    expect(visibleTools()).toEqual(['MongoDB database', 'Redis cache']);
    tab('pay').click();
    expect(root.querySelector<HTMLElement>('[data-empty]')!.hidden).toBe(false);
    expect(root.querySelector('[data-count]')!.textContent).toBe('Showing 0 tools');
  });
});
