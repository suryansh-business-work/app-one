// The /tech-stacks explorer: vertical category tabs, a search box and a billing filter over server-rendered tool cards.
// Without JavaScript every category is listed in full; this script only hides what does not match.

export type BillingFilter = 'all' | 'vendor' | 'free' | 'self';

export interface Filter {
  cat: string;
  query: string;
  billing: BillingFilter;
}

/** True when a tool card matches the search text (name, job, category) and the billing filter. */
export function matches(text: string, billing: string, filter: Pick<Filter, 'query' | 'billing'>): boolean {
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  const hay = text.toLowerCase();
  return (filter.billing === 'all' || filter.billing === billing) && words.every((w) => hay.includes(w));
}

/** The tab to focus after an arrow, Home or End key in a list of `count` tabs, or null for any other key. */
export function nextIndex(current: number, key: string, count: number): number | null {
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight':
      return (current + 1) % count;
    case 'ArrowUp':
    case 'ArrowLeft':
      return (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

export function countLabel(n: number): string {
  return n === 1 ? 'Showing 1 tool' : `Showing ${n} tools`;
}

/** Wires the explorer inside `root` (markup from src/pages/tech-stacks.astro). Returns the filter function, for tests. */
export function bindStack(root: HTMLElement): (next: Partial<Filter>) => Filter {
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const panels = [...root.querySelectorAll<HTMLElement>('[data-panel]')];
  const chips = [...root.querySelectorAll<HTMLButtonElement>('[data-billing-filter]')];
  const search = root.querySelector<HTMLInputElement>('[data-search]')!;
  const empty = root.querySelector<HTMLElement>('[data-empty]')!;
  const count = root.querySelector<HTMLElement>('[data-count]')!;
  const state: Filter = { cat: 'all', query: '', billing: 'all' };

  const apply = (next: Partial<Filter>): Filter => {
    Object.assign(state, next);
    const perCat = new Map<string, number>();
    let shown = 0;
    let total = 0;
    for (const panel of panels) {
      const id = String(panel.dataset.panel);
      let n = 0;
      for (const card of panel.querySelectorAll<HTMLElement>('[data-tool]')) {
        card.hidden = !matches(String(card.dataset.text), String(card.dataset.billing), state);
        if (!card.hidden) n += 1;
      }
      // A group heading (Calling, SMS, ...) hides when none of its tools match.
      for (const group of panel.querySelectorAll<HTMLElement>('[data-group]')) {
        group.hidden = !group.querySelector('[data-tool]:not([hidden])');
      }
      perCat.set(id, n);
      total += n;
      panel.hidden = n === 0 || (state.cat !== 'all' && state.cat !== id);
      if (!panel.hidden) shown += n;
    }
    for (const tab of tabs) {
      const id = String(tab.dataset.cat);
      const selected = id === state.cat;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      tab.querySelector('[data-n]')!.textContent = String(id === 'all' ? total : perCat.get(id));
    }
    for (const chip of chips) chip.setAttribute('aria-pressed', String(chip.dataset.billingFilter === state.billing));
    // The "and many more" tiles describe a whole category, so they step aside while a search or filter is on.
    root.classList.toggle('is-filtering', state.query.trim() !== '' || state.billing !== 'all');
    empty.hidden = shown > 0;
    count.textContent = countLabel(shown);
    return { ...state };
  };

  // One category is far shorter than All, so the page shrinks under the visitor. When they had scrolled into the
  // explorer, bring the start of the tool view back to the top; otherwise the browser leaves them at the bottom of
  // the page, with the category list scrolled away.
  const view = root.querySelector<HTMLElement>('[role="tabpanel"]') ?? root;
  const pick = (cat: string) => {
    apply({ cat });
    if (root.getBoundingClientRect().top < 0) view.scrollIntoView({ block: 'start' });
  };

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => pick(String(tab.dataset.cat)));
    tab.addEventListener('keydown', (e) => {
      const to = nextIndex(i, e.key, tabs.length);
      if (to === null) return;
      e.preventDefault();
      const target = tabs[to]!;
      target.focus();
      pick(String(target.dataset.cat));
    });
  });
  // A search looks across every category, so the view switches to All.
  search.addEventListener('input', () => apply({ query: search.value, cat: search.value.trim() ? 'all' : state.cat }));
  for (const chip of chips) {
    chip.addEventListener('click', () => apply({ billing: chip.dataset.billingFilter as BillingFilter }));
  }

  root.classList.add('is-live');
  // A link such as /tech-stacks#kyc or #whatsapp opens the category holding that id: on load, and when the hash
  // changes on this page (a same-page link only changes the hash, it does not reload).
  const openHash = () => {
    const target = location.hash.length > 1 ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
    const panel = target?.closest<HTMLElement>('[data-panel]');
    if (target && panel && root.contains(panel)) {
      apply({ cat: String(panel.dataset.panel) });
      target.scrollIntoView({ block: 'start' });
    }
  };
  openHash();
  window.addEventListener('hashchange', openHash);
  return apply;
}
