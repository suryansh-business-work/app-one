import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import source from '../../../server/src/website/site.js?raw';

/** The script runs on somebody else's page: these tests load it into one and look at what a visitor gets. */

interface Tag {
  refresh: () => Promise<void>;
  track: (kind: string, more?: { value?: number }) => void;
}
const tag = () => (window as unknown as { dashMarketing: Tag }).dashMarketing;

const variant = { id: 'a', weight: 1, title: 'Sale', text: 'Half price', buttonLabel: 'Shop', buttonLink: '#sale', image: '', background: '', color: '' };
const form = { on: false, askName: false, askPhone: false, askMessage: false, consent: '', thanks: '' };
const item = (more: object) => ({
  id: 'c1', kind: 'popup', pages: [], exceptPages: [], device: 'any', trigger: 'load', triggerValue: 0, againHours: 24, variants: [variant], form, accent: '',
  ...more,
});

let items: object[] = [];
let sent: { path: string; body: Record<string, unknown> }[] = [];
let lead: { status: number; body: object } = { status: 200, body: { thanks: 'See you soon' } };

const kinds = () => sent.filter((s) => s.path === 'web-events').map((s) => (s.body['events'] as { kind: string }[])[0]?.kind);
const journeys = () => sent.filter((s) => s.path === 'journeys').map((s) => s.body);

async function load(...list: object[]) {
  items = list;
  const src = { src: 'https://market.example.com/api/p/acme/site.js' };
  vi.spyOn(document, 'currentScript', 'get').mockReturnValue(src as unknown as HTMLScriptElement);
  new Function(source)();
  await settle();
}
const settle = () => vi.advanceTimersByTimeAsync(0);
const box = () => document.querySelector<HTMLElement>('[data-dash-campaign]');
const press = (name: string) => [...document.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent) === name)?.click();

beforeEach(() => {
  vi.useFakeTimers();
  sent = [];
  lead = { status: 200, body: { thanks: 'See you soon' } };
  window.innerWidth = 1200;
  history.replaceState(null, '', '/');
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const path = url.replace('https://market.example.com/api/p/acme/', '');
    if (path === 'web-campaigns') return Promise.resolve(Response.json({ maxPerVisit: 1, items }));
    sent.push({ path, body: JSON.parse(init?.body as string) as Record<string, unknown> });
    return Promise.resolve(path === 'web-leads' ? Response.json(lead.body, { status: lead.status }) : Response.json({}));
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  document.documentElement.removeAttribute('style');
  localStorage.clear();
  sessionStorage.clear();
  Reflect.deleteProperty(window, 'dashMarketing');
});

test('a pop-up takes the focus, closes with Escape and does not come back until its time', async () => {
  const before = document.createElement('button');
  document.body.append(before);
  before.focus();
  await load(item({}));
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog?.getAttribute('aria-label')).toBe('Sale');
  expect(dialog?.textContent).toContain('Half price');
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Close');
  const tab = (shiftKey: boolean) => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey }));
  tab(true);
  expect(document.activeElement?.textContent).toBe('Shop');
  tab(false);
  expect(document.activeElement?.getAttribute('aria-label')).toBe('Close');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(box()).toBeNull();
  expect(document.activeElement).toBe(before);
  expect(kinds()).toEqual(['view', 'close']);
  expect(sent[0]?.body['visitor']).toMatch(/^[0-9a-f]{24}$/);
  sessionStorage.clear();
  await tag().refresh();
  expect(box()).toBeNull();
  vi.setSystemTime(Date.now() + 25 * 3_600_000);
  await tag().refresh();
  expect(box()).not.toBeNull();
});

test('one of a kind shows, one pop-up a visit, and only on its pages and devices', async () => {
  history.replaceState(null, '', '/shop/cart');
  await load(
    item({ id: 'off', exceptPages: ['/shop/*'] }),
    item({ id: 'phone', device: 'mobile' }),
    item({ id: 'here', pages: ['/shop/*'] }),
    item({ id: 'less' }),
    item({ id: 'corner', kind: 'card' }),
    item({ id: 'bar', kind: 'bar' }),
  );
  const ids = [...document.querySelectorAll<HTMLElement>('[data-dash-campaign]')].map((b) => b.dataset['dashCampaign']);
  expect(ids).toEqual(['bar', 'here']);
  press('Shop');
  document.querySelector<HTMLAnchorElement>('[data-dash-campaign="here"] a')?.click();
  expect(kinds()).toContain('click');
});

test('it waits for its moment', async () => {
  await load(item({ kind: 'card', trigger: 'delay', triggerValue: 5 }), item({ id: 'b', kind: 'bar', trigger: 'exit' }));
  expect(box()).toBeNull();
  document.documentElement.dispatchEvent(new MouseEvent('mouseleave', { clientY: 5 }));
  expect(box()).toBeNull();
  document.documentElement.dispatchEvent(new MouseEvent('mouseleave', { clientY: -1 }));
  expect(box()?.dataset['dashCampaign']).toBe('b');
  await vi.advanceTimersByTimeAsync(5000);
  expect(document.querySelectorAll('[data-dash-campaign]')).toHaveLength(2);
});

test('after enough was scrolled, and on a phone after half a minute instead of the pointer leaving', async () => {
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(window.innerHeight + 1000);
  await load(item({ trigger: 'scroll', triggerValue: 50 }));
  window.scrollY = 100;
  window.dispatchEvent(new Event('scroll'));
  expect(box()).toBeNull();
  window.scrollY = 600;
  window.dispatchEvent(new Event('scroll'));
  expect(box()).not.toBeNull();
  sessionStorage.clear();
  localStorage.clear();
  window.innerWidth = 400;
  items = [item({ trigger: 'exit' })];
  await tag().refresh();
  expect(box()).toBeNull();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(box()).not.toBeNull();
});

test('a browser keeps seeing the same version', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.9);
  const two = [variant, { ...variant, id: 'b', title: 'Second' }];
  await load(item({ kind: 'bar', variants: two }));
  expect(box()?.textContent).toContain('Second');
  vi.spyOn(Math, 'random').mockReturnValue(0);
  await tag().refresh();
  expect(box()?.textContent).toContain('Second');
});

test('a seasonal look colours the page, with or without a ribbon', async () => {
  const plain = { ...variant, title: '', text: '' };
  await load(item({ kind: 'look', accent: '#f9a825', variants: [plain] }));
  expect(document.documentElement.style.getPropertyValue('--brand-accent')).toBe('#f9a825');
  expect(box()).toBeNull();
  expect(kinds()).toEqual(['view']);
  items = [item({ kind: 'look', accent: '#f9a825' })];
  await tag().refresh();
  expect(box()?.style.color).toBe('rgb(17, 17, 17)');
  items = [];
  await tag().refresh();
  expect(document.documentElement.style.getPropertyValue('--brand-accent')).toBe('');
});

test('a form says what is wrong, and thanks', async () => {
  const asks = { on: true, askName: true, askPhone: true, askMessage: true, consent: 'Send me offers', thanks: 'See you soon' };
  localStorage.setItem('dm.click', 'abc');
  await load(item({ form: asks, variants: [{ ...variant, image: 'https://x.example/a.png' }] }));
  const set = (name: string, value: string) => {
    const input = document.querySelector<HTMLInputElement>(`input[name="${name}"]`);
    if (input) input.value = value;
  };
  set('name', 'Asha');
  set('email', 'asha@example.com');
  set('phone', '98765 43210');
  const message = document.querySelector('textarea');
  expect(message?.required).toBe(false);
  if (message) message.value = 'Do you cater?';
  const tick = document.querySelector<HTMLInputElement>('input[type="checkbox"]');
  expect(tick?.checked).toBe(false);
  tick?.click();
  lead = { status: 422, body: { error: 'Check the fields.', fields: { email: 'Give your email address' } } };
  const send = () => document.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
  send();
  await settle();
  expect(document.querySelector('[role="status"]')?.textContent).toBe('Give your email address');
  lead = { status: 200, body: { thanks: 'See you soon' } };
  send();
  await settle();
  expect(box()?.textContent).toContain('See you soon');
  expect(sent.find((s) => s.path === 'web-leads')?.body).toEqual({
    campaign: 'c1', variant: 'a', page: '/', name: 'Asha', email: 'asha@example.com', phone: '98765 43210', message: 'Do you cater?', consent: true, website: '',
  });
  expect(journeys()).toEqual([{ click: 'abc', kind: 'lead', page: '/' }]);
});

test('a click on a short link has its journey', async () => {
  history.replaceState(null, '', '/?dlc=abc');
  await load();
  tag().track('order', { value: 1200 });
  await tag().refresh();
  expect(journeys()).toEqual([
    { click: 'abc', kind: 'visit', page: '/' },
    { click: 'abc', kind: 'order', page: '/', value: 1200 },
  ]);
});

test('a browser that asks not to be followed is not', async () => {
  vi.stubGlobal('navigator', { globalPrivacyControl: true });
  history.replaceState(null, '', '/?dlc=abc');
  await load(item({}));
  tag().track('signup');
  expect(journeys()).toEqual([]);
  expect(sent.map((s) => s.body['visitor'])).toEqual(['']);
  expect(localStorage.getItem('dm.v')).toBeNull();
});

test('something broken is reported and leaves the page alone', async () => {
  await load(item({ variants: [{ ...variant, background: 5 }] }));
  expect(box()).toBeNull();
  expect(kinds()).toEqual(['error']);
});
