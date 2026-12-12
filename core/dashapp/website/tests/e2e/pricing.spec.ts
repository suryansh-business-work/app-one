// The /pricing estimate and the consultation form. The API is mocked with page.route, so no lead is ever written
// and the spec is safe against production too.
import { expect, test } from '@playwright/test';

test('pricing: both calculators update live in any currency and a meeting request carries the estimate', async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(e.message));
  const bodies: string[] = [];
  await page.route('**/api/graphql', async (route) => {
    bodies.push(route.request().postData() ?? '');
    await route.fulfill({ json: { data: { submitContact: { __typename: 'SubmitContactSuccess', id: 'lead-1' } } } });
  });

  await page.goto('/pricing');
  const planner = page.locator('[data-planner]');
  await expect(planner).toHaveClass(/is-live/);
  const sum = page.locator('.planner__sum');
  await expect(planner.locator('.estimate-note').first()).toContainText('allow 20–30% either way');
  // US dollars until the visitor picks another currency; rupees give known figures to check.
  const currency = page.getByLabel('Show prices in');
  await expect(currency).toHaveValue('USD');
  await expect(planner.locator('fieldset', { hasText: 'Features' }).first()).toContainText('final scope and price are agreed');
  await currency.selectOption('INR');

  // Tab 1: running cost of the tools. The preset has mobile web, iOS and Android; without iOS the figures are known.
  const ios = planner.locator('label.choice:has(input[value="ios"])');
  await expect(ios.locator('input')).toBeChecked();
  await expect(planner.locator('[data-line="apple"]')).toBeVisible();
  await ios.click();
  await expect(sum.locator('[data-out="tools"]')).toHaveText('₹2,800 – ₹11,500');
  await expect(sum.locator('[data-out="setup"]')).toHaveText('₹2,300');
  const play = planner.locator('[data-line="google-play"]');
  await expect(play.getByRole('link', { name: /Google Play Console/ })).toHaveAttribute('href', 'https://developer.android.com/');
  await expect(play).toContainText('US$25 one time');
  await expect(planner.locator('[data-line="apple"]')).toBeHidden();
  await ios.click();
  const apple = planner.locator('[data-line="apple"]');
  await expect(apple).toBeVisible();
  await expect(apple.getByRole('link', { name: /Apple Developer Program/ })).toHaveAttribute('href', 'https://developer.apple.com/');
  await expect(apple).toContainText('US$99, paid up front, renews yearly');
  await expect(apple.locator('[data-amount]')).toHaveText(/^₹[\d,]+ up front$/);

  await planner.locator('label.choice', { hasText: 'Photo and file uploads' }).click();
  await expect(planner.locator('[data-line="media"] [data-amount]')).toHaveText('₹110 – ₹5,100 / month');

  // TV and Watch are offered, unticked, with the devices they cover.
  for (const id of ['tv', 'watch']) await expect(planner.locator(`label.choice:has(input[value="${id}"]) input`)).not.toBeChecked();
  await expect(planner.locator('label.choice:has(input[value="tv"])')).toContainText('Fire TV (Alexa)');
  await expect(planner.locator('label.choice:has(input[value="watch"])')).toContainText('Apple Watch');

  // An item in the visitor's own words, in every section: a ticked box, with or without a price, no repeats,
  // remembered on return.
  const addTile = (section: string) => planner.locator(`[data-custom-add="${section}"]`);
  await expect(addTile('platforms')).toBeVisible();
  await expect(addTile('modules')).toBeVisible();
  await expect(addTile('infra')).toBeVisible();
  const own = planner.getByLabel('Add a feature of your own');
  await own.fill('Loyalty points');
  await own.press('Enter');
  const loyalty = planner.locator('.choice-custom', { hasText: 'Loyalty points' });
  await expect(loyalty.locator('input[type="checkbox"]')).toBeChecked();
  await expect(loyalty.getByLabel('Price of Loyalty points, one time')).toHaveValue('');
  await expect(planner.locator('[data-custom-msg="features"]')).toContainText('priced in the meeting');
  await expect(own).toHaveValue('');
  await own.fill('loyalty POINTS');
  await addTile('features').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(planner.locator('[data-custom-msg="features"]')).toContainText('already on the list');
  await own.fill('');
  const kiosk = addTile('platforms');
  await kiosk.getByLabel('Add a platform of your own').fill('Kiosk');
  await kiosk.locator('[data-custom-price]').fill('abc');
  await kiosk.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(planner.locator('[data-custom-msg="platforms"]')).toContainText('Type the price as a number');
  await kiosk.locator('[data-custom-price]').fill('20,000');
  await kiosk.locator('[data-custom-price]').press('Enter');
  await expect(planner.locator('[data-custom-msg="platforms"]')).toContainText('Added “Kiosk” at ₹20,000, added to the build price.');
  await expect(planner.locator('.choice-custom', { hasText: 'Kiosk' }).getByLabel('Price of Kiosk, one time')).toHaveValue('20000');
  const back = await page.context().newPage();
  await back.goto('/pricing');
  await expect(back.locator('.choice-custom', { hasText: 'Loyalty points' }).locator('input[type="checkbox"]')).toBeChecked();
  await expect(back.locator('.choice-custom', { hasText: 'Kiosk' }).getByLabel('Price of Kiosk, one time')).toHaveValue('20000');
  await back.close();

  // Another currency: every figure follows, and the choice is remembered.
  await currency.selectOption('USD');
  await expect(sum.locator('[data-out="tools"]')).toHaveText(/^\$\d+ – \$\d+$/);
  await expect(sum.locator('[data-out="setup"]')).toHaveText('$124');
  await expect(planner.locator('label.choice:has(input[value="User profiles"]) [data-inr]')).toHaveText(/^\+\$\d+$/);
  await currency.selectOption('EUR');
  await expect(sum.locator('[data-out="tools"]')).toHaveText(/^€\d+ – €\d+$/);
  const again = await page.context().newPage();
  await again.goto('/pricing');
  await expect(again.getByLabel('Show prices in')).toHaveValue('EUR');
  await again.close();
  await currency.selectOption('USD');

  await expect(planner.locator('[data-scale-note]')).toBeHidden();
  await planner.locator('input[name="users"]').fill('4');
  await expect(planner.locator('output[data-out="users"]')).toHaveText('2,00,000');
  await expect(planner.locator('[data-scale-note]')).toBeVisible();

  // Tab 2: the DashApp build price.
  await planner.getByRole('button', { name: /Next: build price/ }).click();
  const buildTab = page.getByRole('tab', { name: /Build price/ });
  await expect(buildTab).toHaveAttribute('aria-selected', 'true');
  await expect(buildTab).toBeFocused();
  await expect(planner.locator('[data-out="recap"]')).toHaveText('Mobile web, iOS, Android, Kiosk · 6 features · 2,00,000 monthly users');
  const items = planner.locator('[data-build-items]');
  await expect(items).toContainText('Photo and file uploads');
  await expect(items).toContainText('Loyalty pointsIn the meeting');
  await expect(items).toContainText(/Kiosk\$\d+/);
  const build = sum.locator('[data-out="build"]');
  await expect(build).toHaveText(/^\$[\d,]+ – \$[\d,]+$/);
  // A price typed on an own item's card goes into the build price.
  const money = (t: string) => Number(t.split('–')[0]!.replace(/[^\d]/g, ''));
  const before = money((await build.textContent())!);
  await planner.getByRole('tab', { name: /Running cost/ }).click();
  await loyalty.getByLabel('Price of Loyalty points, one time').fill('1000');
  await loyalty.getByLabel('Price of Loyalty points, one time').press('Tab');
  await expect(planner.locator('[data-custom-msg="features"]')).toContainText('“Loyalty points” at $1,000, added to the build price.');
  await planner.getByRole('tab', { name: /Build price/ }).click();
  await expect(items).toContainText('Loyalty points$1,000');
  expect(money((await build.textContent())!)).toBeGreaterThan(before);
  await planner.locator('label.choice:has(input[value="care"])').click();
  await expect(sum.locator('[data-out="support"]')).toHaveText(/^\$\d+ \/ month$/);
  await planner.getByRole('button', { name: 'Change' }).click();
  await expect(page.getByRole('tab', { name: /Running cost/ })).toHaveAttribute('aria-selected', 'true');

  // The meeting form: a time is required, then the request goes out with the estimate.
  const form = page.locator('#booking-form');
  await form.scrollIntoViewIfNeeded();
  await expect(form.locator('[data-days] label.slot')).toHaveCount(10);
  await form.getByLabel('Name', { exact: true }).fill('Asha');
  await form.getByLabel('Work email').fill('asha@example.com');
  await form.getByLabel('What would you like to discuss?').fill('A booking app for yoga studios with deposits.');
  await form.getByRole('button', { name: 'Request this meeting' }).click();
  await expect(form.locator('#bk-slot-error')).toHaveText('Pick a day and a time for the call.');
  expect(bodies).toEqual([]);

  await form.locator('[data-days] label.slot').nth(1).click();
  await form.locator('[data-times] label.slot').first().click();
  await expect(form.locator('#bk-slot-error')).toHaveText('');
  await form.getByRole('button', { name: 'Request this meeting' }).click();
  await expect(form.locator('#bk-status')).toContainText('Request sent for');
  expect(bodies).toHaveLength(1);
  const message = JSON.parse(bodies[0]!).variables.input.message as string;
  expect(message).toMatch(/^Consultation request\n\nMeeting: .+ IST.*, 30 minutes, video call\n/);
  expect(message).toContain('To discuss: A booking app for yoga studios with deposits.');
  expect(message).toContain('allow 20–30% either way');
  expect(message).toContain('Amounts in USD, converted at the rates of');
  expect(message).toContain('Features: Sign-up and login, User profiles, Payments, Push notifications, Photo and file uploads');
  expect(message).toContain('Loyalty points (own: +$1,000)');
  expect(message).toMatch(/Platforms: Mobile web, iOS, Android, Kiosk \(own: \+\$\d+\)/);
  expect(message).toMatch(/Support: Care, \$\d+\/month/);
  expect(message).toContain('- Apple Developer Program: $99 up front');
  expect(message).toContain('- Google Play Console: $25 up front');
  expect(message).toContain('For reference only, not a final price');
  expect(problems).toEqual([]);
});
