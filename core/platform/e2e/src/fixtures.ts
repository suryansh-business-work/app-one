/** The portal under test (one per worker), and signed-in browser pages that notice every error. */
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { Api } from './api.ts';
import { expected } from './expected.ts';
import { A, people } from './people.ts';
import { definitionOf, type Definition, type Section } from './portals.ts';
import { PIXEL, seed, type Seeded } from './seed.ts';
import { startPortal, type Person, type PortalServer } from './server.ts';

export type PortalOptions = { portal: string };
export type Stack = { server: PortalServer; definition: Definition; ids: Seeded; refused: string[] };

/** The live stream, and the client portal's question for news, which the server answers when there is some. */
const STAYS_OPEN = /\/live$|\/client\/signals(\?|$)/;

/** What went wrong in a page since the last look. */
export class Watch {
  readonly problems: string[] = [];
  /** Requests under way, without the live stream that stays open. */
  busy = 0;
  /** Axe is at work: it runs a script in every frame, and a preview without scripts refuses that with a console error. */
  auditing = false;
  /** Answers a test causes on purpose: `POST /m/leads 422`. */
  readonly allowed: RegExp[] = [];
  readonly #portal: string;
  readonly #origin: string;

  constructor(page: Page, portal: string, origin: string) {
    this.#portal = portal;
    this.#origin = origin;
    const ours = new WeakSet<object>();
    page.on('console', (message) => {
      // The browser repeats each failed answer here without saying which; `response` below reports it with its address.
      if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) this.#note(`console: ${message.text()}`);
    });
    page.on('pageerror', (error) => this.#note(`uncaught: ${error.stack ?? error.message}`));
    page.on('request', (request) => {
      if (STAYS_OPEN.test(request.url()) || !request.url().startsWith(origin)) return;
      ours.add(request);
      this.busy += 1;
    });
    const done = (request: object) => {
      if (ours.delete(request)) this.busy -= 1;
    };
    page.on('requestfinished', done);
    page.on('requestfailed', (request) => {
      done(request);
      const why = request.failure()?.errorText ?? '';
      // The page itself cancels reads it no longer needs (another page or filter was opened).
      if (why !== 'net::ERR_ABORTED') this.#note(`failed: ${request.method()} ${this.#path(request.url())} ${why}`);
    });
    page.on('response', (response) => {
      if (response.status() >= 400) this.#note(`answer: ${response.request().method()} ${this.#path(response.url())} ${response.status()}`);
    });
  }

  #path(url: string) {
    return url.startsWith(this.#origin) ? url.slice(this.#origin.length).replace(/^\/api\/o\/[^/]+/, '') : url;
  }

  #note(problem: string) {
    if (this.auditing && problem.startsWith("console: Blocked script execution in 'about:srcdoc'")) return;
    if (this.allowed.some((rule) => rule.test(problem))) return;
    if (expected.some((rule) => (!rule.portal || rule.portal === this.#portal) && rule.problem.test(problem))) return;
    this.problems.push(problem);
  }
}

export type Signed = { page: Page; context: BrowserContext; watch: Watch; api: Api };
type SignIn = (person: Person, options?: { org?: string; width?: number; height?: number }) => Promise<Signed>;

export const test = base.extend<{ signIn: SignIn }, PortalOptions & { stack: Stack }>({
  portal: ['', { option: true, scope: 'worker' }],
  stack: [async ({ portal }, use) => {
    const server = await startPortal(portal);
    try {
      const definition = definitionOf(portal);
      await use({ server, definition, ...await seed(server, definition) });
    } finally {
      await server.stop();
    }
  }, { scope: 'worker', timeout: 180_000 }],
  signIn: async ({ browser, stack }, use, info) => {
    const open: Signed[] = [];
    await use(async (person, options = {}) => {
      const context = await browser.newContext({
        viewport: { width: options.width ?? 1440, height: options.height ?? 900 },
        reducedMotion: 'reduce', locale: 'en-GB', timezoneId: 'UTC', acceptDownloads: true,
      });
      const token = stack.server.signIn(person);
      // Links in the seeded records lead to made-up addresses. Nothing leaves this machine: a picture is a pixel, the rest is empty.
      await context.route((url) => url.origin !== stack.server.url && url.protocol.startsWith('http'), (route) => (
        route.request().resourceType() === 'image' ? route.fulfill({ contentType: 'image/png', body: PIXEL }) : route.fulfill({ contentType: 'text/html', body: '' })
      ));
      await context.addCookies([{ name: 'dashapp_sso', value: token, url: stack.server.url }]);
      const page = await context.newPage();
      const signed = { page, context, watch: new Watch(page, stack.server.id, stack.server.url), api: new Api(stack.server.url, options.org ?? A.slug, token) };
      open.push(signed);
      return signed;
    });
    if (info.status !== info.expectedStatus && stack.server.log()) await info.attach('server.log', { body: stack.server.log(), contentType: 'text/plain' });
    for (const { context } of open) await context.close();
  },
});

/** The person who sees a section: its owner, or the platform team for sections marked `admin`. */
export const viewer = (section: Section): Person => (section.admin ? people.platform : people.owner);

export const sectionUrl = (stack: Stack, section: string, org = A.slug) => `${stack.server.url}/o/${org}/${section}`;

/** Waits until the page is as a person sees it: data loaded, nothing loading, no animation under way. */
export async function settled({ page, watch }: Signed): Promise<void> {
  await expect.poll(async () => {
    if (watch.busy > 0) return 'requests under way';
    return page.evaluate(() => {
      const waiting = document.querySelector('.MuiSkeleton-root, [role="progressbar"]:not([aria-valuenow])');
      if (waiting) return `still loading: ${waiting.className}`;
      const moving = document.getAnimations().some((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity);
      return moving ? 'animation under way' : 'ready';
    });
  }, { message: 'the page should finish loading', intervals: [50, 50, 100, 100, 200], timeout: 20_000 }).toBe('ready');
}

export { expect };
