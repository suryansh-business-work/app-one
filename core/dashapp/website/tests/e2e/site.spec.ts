// Read-only browser checks. Safe against production (`BASE_URL=https://dashapp.cloud npm run test:e2e -- site`).
import { expect, test } from '@playwright/test';

test.describe('website', () => {
  test('home page renders with no console errors or CSP violations', async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    page.on('pageerror', (e) => problems.push(e.message));
    const res = await page.goto('/');
    expect(res?.status()).toBe(200);
    await expect(page).toHaveTitle(/DashApp/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Build complete apps');
    await expect(page.getByRole('heading', { name: 'Everything an app needs, wired together' })).toBeVisible();
    await expect(page.locator('#contact-form')).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('skip link and navigation reach the contact section', async ({ page, isMobile }) => {
    await page.goto('/');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    await page.getByRole('link', { name: 'Talk to us', exact: true }).click();
    await expect(page).toHaveURL(/#contact$/);
    await expect(page.getByLabel('Name')).toBeInViewport();
    if (!isMobile) await expect(page.locator('header').getByRole('link', { name: 'Features' })).toBeVisible();
  });

  // The scroll-driven scene: custom elements lazy-load three.js and draw once visible.
  test('3D scenes render and the feature tabs drive the active step', async ({ page, isMobile }) => {
    const problems: string[] = [];
    page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
    page.on('pageerror', (e) => problems.push(e.message));
    await page.goto('/');
    await expect(page.locator('dash-scene.hero-scene')).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
    await expect(page.locator('dash-scene.hero-scene canvas')).toBeVisible();

    const tab = page.locator('.tabs [data-tab="2"]');
    await tab.scrollIntoViewIfNeeded();
    await tab.click();
    await expect(tab).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('dash-scene[kind="blocks"]')).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
    if (!isMobile) await expect(page.getByRole('heading', { name: 'A portal for every app' })).toBeVisible();
    expect(problems).toEqual([]);
  });

  test('reduced motion shows the static layout without pinned scenes', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto('/');
    await expect(page.locator('html')).not.toHaveClass(/motion/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Four steps, two approvals' })).toBeVisible();
    await ctx.close();
  });

  test('no horizontal scroll at 320px', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 320, height: 640 } });
    const page = await ctx.newPage();
    await page.goto('/');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await ctx.close();
  });

  test('privacy page and 404', async ({ page }) => {
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy notice');
    const missing = await page.goto('/does-not-exist');
    expect(missing?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
  });

  test('form shows server validation errors beside the fields and keeps the input', async ({ page }) => {
    await page.goto('/#contact');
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
