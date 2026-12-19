/** The portal without a mouse: where the first Tab goes, menus and dialogs that take and give back the focus. */
import type { Locator, Page } from '@playwright/test';
import { audit, readable } from '../src/audit.ts';
import { expect, sectionUrl, settled, test } from '../src/fixtures.ts';
import { people } from '../src/people.ts';
import { portalIds } from '../src/portals.ts';

const focusIsIn = (box: Locator) => box.evaluate((el) => el.contains(document.activeElement));

/** Opens with Enter, keeps the focus through more Tabs than it has controls, closes with Escape, gives the focus back. A menu moves by its arrow keys (Tab leaves it). */
async function trapsAndReturns(page: Page, opener: Locator, box: Locator, keys: readonly string[] = ['Tab', 'Shift+Tab']) {
  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(box).toBeVisible();
  await expect.poll(() => focusIsIn(box), 'the focus moves into it').toBe(true);
  const stops = await box.locator('a[href], button, input, select, textarea, [tabindex]').count();
  for (const key of keys) {
    for (let n = 0; n < Math.min(stops, 40) + 2; n += 1) {
      await page.keyboard.press(key);
      expect(await focusIsIn(box), `${key} ${n + 1} stays inside`).toBe(true);
    }
  }
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
  await expect(opener).toBeFocused();
}

for (const id of portalIds()) {
  test(`${id}: works by keyboard`, { tag: `@${id}` }, async ({ stack, signIn }) => {
    const signed = await signIn(people.owner);
    const { page, watch } = signed;
    const { definition } = stack;
    const form = definition.sections.find((s) => s.kind === 'module' && !s.admin && definition.modules.find((m) => m.id === s.module)?.writes !== 'extension');
    await page.goto(sectionUrl(stack, (form ?? definition.sections.find((s) => !s.admin)!).id));
    await settled(signed);

    await test.step('the first Tab shows a link that skips to the page', async () => {
      await page.keyboard.press('Tab');
      const skip = page.getByRole('link', { name: 'Skip to content' });
      await expect(skip).toBeFocused();
      const box = (await skip.boundingBox())!;
      expect(await skip.evaluate((el, { x, y }) => el.contains(document.elementFromPoint(x, y)), { x: box.x + box.width / 2, y: box.y + box.height / 2 }), 'it can be seen').toBe(true);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('main')).toBeFocused();
    });

    await test.step('every stop of the frame shows where the focus is', async () => {
      await page.getByRole('link', { name: 'Skip to content' }).focus();
      for (let n = 0; n < 8; n += 1) {
        await page.keyboard.press('Tab');
        const seen = await page.evaluate(() => {
          const el = document.activeElement!;
          // A field draws its ring on the frame around the input, a button on itself.
          const ring = [el, el.closest('.MuiInputBase-root')?.querySelector('fieldset')].some((e) => e && (getComputedStyle(e).outlineStyle !== 'none' || Number.parseFloat(getComputedStyle(e).borderTopWidth) >= 2));
          return { name: el.getAttribute('aria-label') ?? el.textContent, ring };
        });
        expect(seen, `stop ${n + 1}`).toMatchObject({ ring: true });
      }
    });

    await test.step('header menus', async () => {
      await trapsAndReturns(page, page.getByRole('button', { name: /^Theme/ }), page.getByRole('menu'), ['ArrowDown', 'ArrowUp']);
      await trapsAndReturns(page, page.getByRole('button', { name: 'Open apps' }), page.getByRole('dialog', { name: 'Apps' }));
    });

    if (form) {
      const module = definition.modules.find((m) => m.id === form.module)!;
      await test.step('the record form', async () => {
        await trapsAndReturns(page, page.getByRole('button', { name: `New ${module.singular.toLowerCase()}`, exact: true }), page.getByRole('dialog'));
        const row = page.getByRole('table').getByRole('row').nth(1);
        await row.focus();
        await page.keyboard.press('Enter');
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(row).toBeFocused();
      });
    }

    await test.step('the menu on a phone', async () => {
      await page.setViewportSize({ width: 375, height: 812 });
      await trapsAndReturns(page, page.getByRole('button', { name: 'Open navigation' }), page.locator('.MuiDrawer-paper'));
    });
    expect(watch.problems, 'errors in the page').toEqual([]);
  });
}

// The frame is the same code in every portal, so its open menus are measured in one of them.
const [first] = portalIds();
test(`${first}: the open menus of the header are accessible`, { tag: `@${first}` }, async ({ stack, signIn }) => {
  const signed = await signIn(people.platform);
  const { page } = signed;
  await page.goto(sectionUrl(stack, 'overview'));
  await settled(signed);
  const findings = [];
  for (const name of [/^Theme/, 'Open apps', /, Account: /, 'North Star Bakery']) {
    await page.getByRole('button', { name }).click();
    findings.push(...await audit(signed, `header: ${String(name)}`));
    await page.keyboard.press('Escape');
    await expect(page.locator('.MuiPopover-root')).toHaveCount(0);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: 'Open navigation' }).click();
  findings.push(...await audit(signed, 'header: navigation', [['phone', 'light'], ['phone', 'dark']]));
  expect(readable(findings), 'accessibility').toEqual([]);
});
