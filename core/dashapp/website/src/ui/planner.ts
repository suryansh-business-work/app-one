// The /pricing estimate: tools running cost and DashApp build price, recalculated on every change, in the currency
// the visitor picks. The numbers come from src/scripts/pricing.ts and src/scripts/currency.ts (unit-tested); this
// file only renders them. The plan is copied into the consultation form's hidden `estimate` field so it travels
// with a meeting request. Visitors can add platforms, features, modules and infrastructure of their own, with an
// optional price; those are kept in localStorage.
// Covered by the Playwright specs.
import { growthUsers } from '../data/pricing';
import {
  addCustom,
  encodePick,
  parseSaved,
  priceCustom,
  removeCustom,
  SECTIONS,
  storageKey,
  toggleCustom,
  type CustomItem,
  type Section,
} from '../scripts/custom-items';
import { DEFAULT_CURRENCY, formatMoney, isCurrency } from '../scripts/currency';
import {
  buildEstimate,
  choicePrice,
  customAmount,
  lineAmount,
  perUserText,
  planSummary,
  rangeText,
  readPlan,
  recapText,
  toolsEstimate,
  usersText,
} from '../scripts/pricing';

type Track = (event: string, props?: Record<string, string | number>) => void;

const CURRENCY_KEY = 'dashapp-currency';

function row(label: string, value: string): HTMLLIElement {
  const li = document.createElement('li');
  const a = document.createElement('span');
  a.textContent = label;
  const b = document.createElement('span');
  b.className = 'amt';
  b.textContent = value;
  li.append(a, b);
  return li;
}

function loadCustom(section: Section): CustomItem[] {
  try {
    return parseSaved(localStorage.getItem(storageKey(section)));
  } catch {
    return [];
  }
}

function saveCustom(section: Section, list: CustomItem[]): void {
  try {
    localStorage.setItem(storageKey(section), JSON.stringify(list));
  } catch {
    // Storage can be blocked: the boxes still work until the page is left.
  }
}

/**
 * One of the visitor's own items: a choice card like the listed ones, with a price field inside it (empty means
 * priced in the meeting) and a remove button. The checkbox value carries the name and price for the estimate.
 */
function customCard(section: Section, f: CustomItem, currency: string): HTMLDivElement {
  const id = `pl-own-${section}-${Math.random().toString(36).slice(2, 8)}`;
  const wrap = document.createElement('div');
  wrap.className = 'choice-custom';
  wrap.dataset['customItem'] = f.name;
  const label = document.createElement('label');
  label.className = 'choice';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.name = `custom-${section}`;
  box.value = encodePick(f);
  box.checked = f.on;
  box.dataset['customName'] = f.name;
  const text = document.createElement('span');
  const note = document.createElement('small');
  note.textContent = 'Your own';
  text.append(f.name, note);
  label.append(box, text);

  const price = document.createElement('div');
  price.className = 'choice-custom__price';
  const priceLabel = document.createElement('label');
  priceLabel.className = 'visually-hidden';
  priceLabel.htmlFor = id;
  priceLabel.textContent = `Price of ${f.name}, one time`;
  const cur = document.createElement('span');
  cur.dataset['out'] = 'currency-code';
  cur.setAttribute('aria-hidden', 'true');
  cur.textContent = currency;
  const input = document.createElement('input');
  input.id = id;
  input.type = 'text';
  input.inputMode = 'decimal';
  input.autocomplete = 'off';
  input.placeholder = 'Add a price';
  input.dataset['customPriceEdit'] = f.name;
  input.value = f.price ? String(customAmount(f.price, currency)) : '';
  price.append(priceLabel, cur, input);

  const drop = document.createElement('button');
  drop.type = 'button';
  drop.className = 'choice-custom__remove';
  drop.setAttribute('aria-label', `Remove ${f.name}`);
  drop.dataset['customRemove'] = f.name;
  drop.textContent = '×';
  wrap.append(label, price, drop);
  return wrap;
}

/**
 * Wires the "add your own" tile of one section. `changed` recalculates the estimate; `currency` is the one shown.
 * Returns a function that shows each own price in a newly picked currency.
 */
function startCustom(form: HTMLFormElement, section: Section, changed: () => void, currency: () => string): (c: string) => void {
  const add = form.querySelector<HTMLElement>(`[data-custom-add="${section}"]`);
  if (!add) return () => {};
  const grid = form.querySelector<HTMLElement>(`[data-custom-grid="${section}"]`)!;
  const input = add.querySelector<HTMLInputElement>('[data-custom-input]')!;
  const priceInput = add.querySelector<HTMLInputElement>('[data-custom-price]')!;
  const msg = form.querySelector<HTMLElement>(`[data-custom-msg="${section}"]`)!;
  const taken = JSON.parse(add.dataset['taken'] ?? '[]') as string[];
  let list = loadCustom(section);

  const say = (text: string, error = false) => {
    msg.textContent = text;
    msg.hidden = !text;
    msg.classList.toggle('is-error', error);
  };
  const render = () => {
    grid.querySelectorAll('[data-custom-item]').forEach((n) => grid.removeChild(n));
    for (const f of list) grid.insertBefore(customCard(section, f, currency()), add);
  };
  const commit = (next: CustomItem[]) => {
    list = next;
    saveCustom(section, list);
    render();
    changed();
  };
  const priced = (item: CustomItem) =>
    item.price ? `at ${formatMoney(item.price.amount, item.price.currency, item.price.amount % 1 ? 2 : 0)}, added to the build price` : 'without a price: it is priced in the meeting';
  const submit = () => {
    const r = addCustom(section, list, input.value, priceInput.value, currency(), taken);
    if (!r.ok) {
      say(r.error, true);
      (r.field === 'price' ? priceInput : input).focus();
      return;
    }
    input.value = '';
    priceInput.value = '';
    commit(r.list);
    say(`Added “${r.item.name}” ${priced(r.item)}.`);
    input.focus();
  };

  add.querySelector('[data-custom-btn]')!.addEventListener('click', submit);
  for (const field of [input, priceInput]) {
    field.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      submit();
    });
  }
  grid.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-custom-remove]');
    if (!btn) return;
    const name = btn.dataset['customRemove'] ?? '';
    commit(removeCustom(list, name));
    say(`Removed “${name}”.`);
    input.focus();
  });
  grid.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    if (el.name === `custom-${section}`) {
      list = toggleCustom(list, el.dataset['customName'] ?? '', el.checked);
      saveCustom(section, list);
      return;
    }
    const name = el.dataset['customPriceEdit'];
    if (name === undefined) return;
    const r = priceCustom(list, name, el.value, currency());
    if (!r.ok) {
      say(r.error, true);
      return;
    }
    list = r.list;
    saveCustom(section, list);
    const item = list.find((f) => f.name === name)!;
    const box = el.closest('[data-custom-item]')!.querySelector<HTMLInputElement>(`input[name="custom-${section}"]`)!;
    box.value = encodePick(item);
    say(`“${name}” ${priced(item)}.`);
    changed();
  });
  // Typing a price does not recalculate on every key: the change event above does, when the field is left.
  grid.addEventListener('input', (e) => {
    if ((e.target as HTMLElement).dataset['customPriceEdit'] !== undefined) e.stopPropagation();
  });
  render();
  add.hidden = false;

  return (c: string) => {
    for (const field of grid.querySelectorAll<HTMLInputElement>('[data-custom-price-edit]')) {
      if (field === document.activeElement) continue;
      const item = list.find((f) => f.name === field.dataset['customPriceEdit']);
      field.value = item?.price ? String(customAmount(item.price, c)) : '';
    }
  };
}

/** The visitor's last choice, else US dollars. */
function startCurrency(): string {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(CURRENCY_KEY);
  } catch {
    // Storage can be blocked; the default is fine.
  }
  return isCurrency(saved) ? saved : DEFAULT_CURRENCY;
}

export function startPlanner(root: HTMLElement, track: Track): void {
  const form = root.querySelector<HTMLFormElement>('[data-plan]')!;
  const users = form.querySelector<HTMLInputElement>('input[name="users"]')!;
  const currency = form.querySelector<HTMLSelectElement>('select[name="currency"]')!;
  const estimate = document.querySelector<HTMLInputElement>('#bk-estimate');
  const set = (key: string, text: string) => root.querySelectorAll(`[data-out="${key}"]`).forEach((n) => { n.textContent = text; });

  currency.value = startCurrency();
  currency.addEventListener('change', () => {
    try {
      localStorage.setItem(CURRENCY_KEY, currency.value);
    } catch {
      // Not remembered; nothing else changes.
    }
  });

  const update = () => {
    const plan = readPlan(new FormData(form));
    const c = plan.currency;
    const tools = toolsEstimate(plan);
    const build = buildEstimate(plan);

    set('users', usersText(plan.users));
    users.setAttribute('aria-valuetext', `${usersText(plan.users)} monthly users`);
    root.querySelectorAll<HTMLElement>('[data-inr]').forEach((n) => {
      n.textContent = choicePrice(Number(n.dataset['inr']), c, n.dataset['per']);
    });

    const max = Math.max(1, ...tools.lines.map((l) => l.cost.high));
    root.querySelectorAll<HTMLElement>('[data-line]').forEach((li) => {
      const hit = tools.lines.find((l) => l.line.id === li.dataset['line']);
      li.hidden = !hit;
      if (!hit) return;
      li.querySelector('[data-amount]')!.textContent = lineAmount(hit, c);
      const bar = li.querySelector<HTMLElement>('[data-bar]')!;
      bar.style.setProperty('--from', `${(hit.cost.low / max) * 100}%`);
      bar.style.setProperty('--to', `${(hit.cost.high / max) * 100}%`);
    });
    set('tools', rangeText(tools.total, c));
    set('setup', rangeText(tools.setup, c));
    root.querySelectorAll<HTMLElement>('[data-setup]').forEach((n) => { n.hidden = !tools.setup.high; });
    set('per-user', perUserText(tools.perUser, c));
    root.querySelector<HTMLElement>('[data-scale-note]')!.hidden = plan.users < growthUsers;

    root.querySelector('[data-build-items]')!.replaceChildren(
      ...build.items.map((i) => row(i.label, formatMoney(i.amount, c))),
      ...build.inMeeting.map((name) => row(name, 'In the meeting')),
    );
    root.querySelector('[data-launch]')!.replaceChildren(
      ...(build.launch.length ? build.launch.map((l) => row(l.name, l.time)) : [row('Pick a platform on the first tab', '')]),
    );
    root.querySelector<HTMLElement>('[data-over-limit]')!.hidden = !build.overLimit;
    set('build', rangeText(build.price, c));
    set('support', build.support ? `${formatMoney(build.support, c)} / month` : 'None');
    set('recap', recapText(plan));
    set('currency-code', c);
    for (const show of showPrices) show(c);
    if (estimate) estimate.value = planSummary(plan);
  };

  const showPrices = SECTIONS.map((section) => startCustom(form, section, update, () => currency.value));
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  form.addEventListener('change', () => track('estimate_changed', { page: location.pathname }), { once: true });
  // Enter in a field must not reload the page.
  form.addEventListener('submit', (e) => e.preventDefault());
  // "Next" and "Change" buttons switch to another tab of the planner.
  root.querySelectorAll<HTMLButtonElement>('[data-goto]').forEach((b) => {
    b.addEventListener('click', () => {
      const tab = document.getElementById(b.dataset['goto'] ?? '');
      tab?.click();
      tab?.focus();
    });
  });
  document.querySelector('[data-estimate-note]')?.removeAttribute('hidden');
  root.classList.add('is-live');
  update();
}
