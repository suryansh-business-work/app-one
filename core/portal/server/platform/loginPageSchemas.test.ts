import assert from 'node:assert/strict';
import test from 'node:test';
import { HttpError } from '../validate.ts';
import { requestLimit } from '../rateLimit.ts';
import { readImage } from './imageFile.ts';
import { contrast, DEFAULT_SETTINGS, isReservedLink, linkFromName, linkSlugSchema, loginPageSaveSchema, loginPageSchema, over, PANEL, supportLabel, textOn } from './loginPageSchemas.ts';

const problems = (value: unknown) => {
  const result = loginPageSchema.safeParse(value);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
};

test('a link is 3 to 40 lowercase letters, digits and single dashes, and no reserved word', () => {
  for (const good of ['acme', 'a1b', 'acme-sons-2', 'a'.repeat(40)]) assert.equal(linkSlugSchema.parse(good), good);
  assert.equal(linkSlugSchema.parse(' Acme '), 'acme', 'spaces and capitals are forgiven');
  for (const bad of ['ab', 'a'.repeat(41), 'acme_sons', 'acme sons', '-acme', 'acme-', 'ac--me', 'acmé', 'a/b', '../etc', 'admin', 'signin', 'dashapp', 'my-dashapp']) {
    assert.equal(linkSlugSchema.safeParse(bad).success, false, bad);
  }
});

test('a link is proposed from the organization name', () => {
  assert.equal(linkFromName('Acme & Sons'), 'acme-sons');
  assert.equal(linkFromName('Acme & Sons', 3), 'acme-sons-3');
  assert.equal(linkFromName('Café Ünï'), 'cafe-uni');
  assert.equal(linkFromName('AB'), 'ab-team');
  assert.equal(linkFromName('Support'), 'support-team');
  assert.equal(linkFromName('My DashApp Shop'), 'my-shop-team');
  assert.equal(linkFromName('दुकान'), 'our-team', 'a name without Latin letters');
  // Whatever the name, the proposal passes the rules.
  for (const name of ['x'.repeat(80), `${'ab '.repeat(26)}z`, 'A', '!!', 'Admin', 'DashApp']) {
    for (const attempt of [1, 2, 50]) assert.ok(linkSlugSchema.safeParse(linkFromName(name, attempt)).success, `${name} ${attempt}: ${linkFromName(name, attempt)}`);
  }
  assert.equal(isReservedLink('acme'), false);
});

test('button text is black or white, whichever is readable, for every brand colour', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(textOn('#4a1fb8'), '#ffffff');
  assert.equal(textOn('#ffd400'), '#000000');
  let worst = 21;
  for (let r = 0; r < 256; r += 15) for (let g = 0; g < 256; g += 15) for (let b = 0; b < 256; b += 15) {
    const color = `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
    worst = Math.min(worst, contrast(color, textOn(color)));
  }
  assert.ok(worst >= 4.5, `worst contrast ${worst}`);
});

test('the words on the frosted panel are readable over any picture, in light and in dark mode', () => {
  assert.equal(over('#ffffff', 0.5, '#000000'), '#808080');
  for (const [mode, { color, opacity, title, text }] of Object.entries(PANEL)) {
    // Every shade of grey: the contrast over any other picture lies between that of black and white.
    for (let shade = 0; shade < 256; shade += 15) {
      const panel = over(color, opacity, `#${shade.toString(16).padStart(2, '0').repeat(3)}`);
      for (const ink of [title, text]) assert.ok(contrast(ink, panel) >= 4.5, `${mode}: ${ink} on ${panel} is ${contrast(ink, panel).toFixed(2)}:1`);
    }
  }
});

test('the settings refuse unsafe colours, links and an enabled page without a link', () => {
  assert.deepEqual(problems(DEFAULT_SETTINGS), []);
  assert.deepEqual(problems({ ...DEFAULT_SETTINGS, enabled: true }), ['slug']);
  assert.deepEqual(problems({ ...DEFAULT_SETTINGS, enabled: true, slug: 'acme' }), []);
  for (const brandColor of ['red', '#fff', 'url(x)', '#12345g', '']) assert.deepEqual(problems({ ...DEFAULT_SETTINGS, brandColor }), ['brandColor'], brandColor);
  for (const support of ['http://acme.com', 'javascript:alert(1)', 'mailto:a@b.com?bcc=x@y.com', 'mailto:', 'https://user:pw@acme.com', 'https://localhost', 'data:text/html,x', 'call us']) {
    assert.deepEqual(problems({ ...DEFAULT_SETTINGS, support }), ['support'], support);
  }
  assert.equal(loginPageSchema.parse({ ...DEFAULT_SETTINGS, support: ' help@acme.com ' }).support, 'mailto:help@acme.com');
  assert.equal(loginPageSchema.parse({ ...DEFAULT_SETTINGS, support: 'https://acme.com/help' }).support, 'https://acme.com/help');
  assert.deepEqual(problems({ ...DEFAULT_SETTINGS, heading: 'x'.repeat(81), text: 'x'.repeat(301), imageAlt: 'x'.repeat(161), imageSide: 'top', panelTitle: 'x'.repeat(61), panelText: 'x'.repeat(141) }), ['heading', 'text', 'imageAlt', 'imageSide', 'panelTitle', 'panelText']);
  assert.equal(supportLabel('mailto:help@acme.com'), 'help@acme.com');
  assert.equal(supportLabel('https://www.acme.com/help'), 'acme.com');
  assert.equal(supportLabel('odd'), 'odd');
});

test('saving accepts only PNG, JPEG and WebP images', () => {
  const save = (image: unknown) => loginPageSaveSchema.safeParse({ ...DEFAULT_SETTINGS, version: 0, image }).success;
  assert.equal(save(undefined), true);
  assert.equal(save(null), true);
  assert.equal(save({ mime: 'image/webp', data: 'AAAA' }), true);
  assert.equal(save({ mime: 'image/svg+xml', data: 'AAAA' }), false);
  assert.equal(save({ mime: 'image/png', data: 'A'.repeat(3_000_000) }), false);
});

test('an upload is checked by its bytes, not by the type it claims', () => {
  const b64 = (bytes: number[] | string) => Buffer.from(bytes as string).toString('base64');
  const jpeg = [0xff, 0xd8, 0xff, 0xe0, 1, 2];
  assert.equal(readImage({ mime: 'image/jpeg', data: b64(jpeg) }, 10, 'too large').mime, 'image/jpeg');
  assert.throws(() => readImage({ mime: 'image/png', data: b64(jpeg) }, 10, 'too large'), /not the image type/);
  assert.throws(() => readImage({ mime: 'image/png', data: b64('<svg onload=alert(1)>') }, 100, 'too large'), /not the image type/);
  assert.throws(() => readImage({ mime: 'image/jpeg', data: b64(jpeg) }, 5, 'too large', 'image: '), /image: too large/);
  assert.throws(() => readImage({ mime: 'image/jpeg', data: '' }, 5, 'too large'), /too large/);
});

test('the request limit counts each caller on its own and starts again after the window', () => {
  const limit = requestLimit(2, 1000);
  limit('a', 0);
  limit('a', 1);
  assert.throws(() => limit('a', 2), (error: unknown) => error instanceof HttpError && error.status === 429);
  limit('b', 2);
  limit('a', 1000);
  // Many callers never make it grow without end.
  for (let i = 0; i < 25_000; i++) limit(`ip${i}`, 1500);
});
