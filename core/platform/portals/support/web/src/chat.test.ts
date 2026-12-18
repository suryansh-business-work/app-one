// @ts-expect-error jsdom ships no types
import { JSDOM, VirtualConsole } from 'jsdom';
// @ts-expect-error this web app has no Node types
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** The script websites embed (public/chat.js), run in a browser window of its own. */
const code = readFileSync('public/chat.js', 'utf8');

type Opened = { url: string; name: string; features: string };

function visit(attrs: Record<string, string>, { opens = true, script = true } = {}) {
  const opened: Opened[] = [];
  const popup = { closed: false, focused: 0, focus: () => { popup.focused += 1; } };
  // jsdom cannot leave a page: it says so here instead of going.
  const said: string[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e: Error) => said.push(e.message));
  const dom = new JSDOM('<p>Shop</p>', { virtualConsole, url: 'https://shop.test/offers?token=secret#top', runScripts: 'outside-only' });
  const w = dom.window;
  w.open = (url: string, name: string, features: string) => {
    opened.push({ url, name, features });
    return opens ? popup : null;
  };
  Object.defineProperty(w.document, 'currentScript', { get: () => (script ? { src: 'https://support.test/chat.js', getAttribute: (k: string) => attrs[k] ?? null } : null) });
  const run = () => { w.eval(code); };
  return { w, popup, opened, said, run, button: () => w.document.querySelector('button') as HTMLButtonElement | null };
}

describe('chat.js', () => {
  it('puts a button on the page that opens the chat in a window, without what the address hides', () => {
    const v = visit({ 'data-org': 'acme' });
    v.run();
    expect(v.button()?.textContent).toBe('Chat with us');
    v.button()!.click();
    expect(v.opened).toEqual([{ url: 'https://support.test/help/acme?tab=chat&from=https%3A%2F%2Fshop.test%2Foffers', name: 'dashapp-chat', features: 'popup,width=420,height=680' }]);
    expect(v.w.localStorage.length).toBe(0);
    expect(v.w.document.cookie).toBe('');
  });

  it('brings an open chat to the front, and opens it again once closed', () => {
    const v = visit({ 'data-org': 'acme' });
    v.run();
    v.button()!.click();
    v.button()!.click();
    expect([v.opened.length, v.popup.focused]).toEqual([1, 1]);
    v.popup.closed = true;
    v.button()!.click();
    expect(v.opened).toHaveLength(2);
  });

  it('takes the words and colour of the site', () => {
    const v = visit({ 'data-org': 'acme', 'data-label': 'Ask us', 'data-color': 'rgb(1, 2, 3)' });
    v.run();
    expect(v.button()?.textContent).toBe('Ask us');
    expect(v.button()?.style.background).toBe('rgb(1, 2, 3)');
    const odd = visit({ 'data-org': 'acme', 'data-color': 'no colour' });
    odd.run();
    expect(odd.button()?.style.background).toBe('rgb(31, 29, 43)');
  });

  it('waits for the page, and stays away without an organization', () => {
    const v = visit({ 'data-org': 'acme' });
    const body = v.w.document.body;
    body.remove();
    v.run();
    expect(v.button()).toBeNull();
    v.w.document.documentElement.appendChild(body);
    v.w.document.dispatchEvent(new v.w.Event('DOMContentLoaded'));
    expect(v.button()).not.toBeNull();
    for (const none of [visit({}), visit({ 'data-org': 'acme' }, { script: false })]) {
      none.run();
      expect(none.button()).toBeNull();
    }
  });

  it('goes to the page itself when the browser opens no window', () => {
    const v = visit({ 'data-org': 'acme' }, { opens: false });
    v.run();
    v.button()!.click();
    expect(v.opened).toHaveLength(1);
    expect(v.said.join()).toContain('navigation');
  });
});
