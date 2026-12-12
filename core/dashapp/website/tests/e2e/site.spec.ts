// Read-only browser checks. Safe against production (`BASE_URL=https://dashapp.cloud npm run test:e2e -- site`):
// nothing here submits a form with valid data, so no lead is ever written.
import { expect, test, type Page } from '@playwright/test';

const PAGES: [path: string, h1: RegExp][] = [
  ['/', /From Idea to Market/],
  ['/platform', /./],
  ['/mvp-development', /./],
  ['/market-validation', /./],
  ['/technology', /./],
  ['/solutions', /./],
  ['/pricing', /Pricing is scoped/],
  ['/about', /./],
  ['/contact', /./],
  ['/build-your-mvp', /Scope your MVP in seven steps/],
  ['/privacy', /^Privacy notice$/],
];

function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  return problems;
}

test.describe('website', () => {
  for (const [path, h1] of PAGES) {
    test(`${path} renders with no console errors or CSP violations`, async ({ page }) => {
      const problems = watch(page);
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page).toHaveTitle(/DashApp/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(h1);
      expect(problems).toEqual([]);
    });
  }

  test('skip link, navigation and the header CTA', async ({ page, isMobile }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    if (isMobile) {
      await page.locator('.menu summary').click();
      await page.locator('.menu__panel').getByRole('link', { name: 'Pricing' }).click();
    } else {
      await page.locator('header').getByRole('link', { name: 'Pricing' }).click();
    }
    await expect(page).toHaveURL(/\/pricing$/);
    await expect(page.locator('#booking-form')).toBeAttached();
  });

  test('hero pipeline tabs switch with the mouse and the keyboard', async ({ page }) => {
    await page.goto('/');
    const tabs = page.getByRole('tablist', { name: 'From idea to scale' }).getByRole('tab');
    await expect(tabs).toHaveCount(5);
    await tabs.nth(2).click();
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(tabs.nth(3)).toHaveAttribute('aria-selected', 'true');
    await expect(tabs.nth(3)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  });

  test('theme toggle switches and remembers the colour theme', async ({ page }) => {
    await page.goto('/');
    const before = await page.locator('html').getAttribute('data-theme');
    await page.locator('[data-theme-toggle]').click();
    const after = await page.locator('html').getAttribute('data-theme');
    expect(after).not.toBe(before);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', after ?? '');
  });

  test('the MVP builder walks every step and shows the launch plan', async ({ page }) => {
    await page.goto('/build-your-mvp');
    const next = page.locator('#builder-form [data-next]');
    await next.click();
    await expect(page.locator('#mb-step-error')).toContainText('at least 30 characters');
    await page.locator('#mb-idea').fill('A booking app for yoga studios. Members book a class, pay a deposit and get an SMS reminder.');
    await next.click();
    for (const group of ['Industry', 'Platforms', 'Features']) {
      await next.click();
      await expect(page.locator('#mb-step-error')).not.toBeEmpty();
      await page.getByRole('group', { name: group }).locator('label').first().click();
      await next.click();
    }
    await next.click(); // business modules are optional
    await page.getByRole('group', { name: 'Who the app is for' }).locator('label').first().click();
    await next.click();
    await expect(page.getByRole('heading', { name: /Review your MVP scope/ })).toBeVisible();
    await expect(page.locator('#builder-form [data-plan]')).toContainText('7 days');
    await expect(page.getByRole('button', { name: 'Submit enquiry' })).toBeVisible();
    await page.locator('#builder-form [data-back]').click();
    await expect(page.getByRole('heading', { name: /Define your target audience/ })).toBeVisible();
  });

  test('reduced motion shows every section without animation', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.locator('html')).not.toHaveClass(/motion/);
    await expect(page.getByRole('heading', { name: /Start Small/ })).toBeVisible();
    await ctx.close();
  });

  test('no horizontal scroll at 320px', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 640 } });
    const page = await ctx.newPage();
    for (const [path] of PAGES) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, path).toBeLessThanOrEqual(0);
    }
    await ctx.close();
  });

  test('404 page', async ({ page }) => {
    const missing = await page.goto('/does-not-exist');
    expect(missing?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
  });

  test('form shows server validation errors beside the fields and keeps the input', async ({ page }) => {
    await page.goto('/contact');
    await page.getByLabel('Name').fill('A');
    await page.getByLabel('Work email').fill('not-an-email');
    await page.getByLabel('What do you want to build?').fill('short');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.locator('#cf-status')).toHaveText('Please fix the highlighted fields.');
    await expect(page.locator('#cf-email-error')).toHaveText('Enter a valid email address.');
    await expect(page.getByLabel('Work email')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByLabel('Work email')).toHaveValue('not-an-email');
  });

  test('API health is up', async ({ request }) => {
    const res = await request.get('/health');
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok', database: true });
  });
});
