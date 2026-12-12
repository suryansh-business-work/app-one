import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertUsableSlug, displayNameSchema, HttpError, parseInput, toSlug, toStandardFileName } from './validate.ts';

test('toSlug converts display names to lowercase hyphenated folders', () => {
  assert.equal(toSlug('Pet Care'), 'pet-care');
  assert.equal(toSlug('  Café  Délice!! '), 'cafe-delice');
  assert.equal(toSlug('My_App.v2'), 'my-app-v2');
  assert.equal(toSlug('!!!'), '');
});

test('assertUsableSlug rejects empty and reserved names', () => {
  assert.equal(assertUsableSlug('pet-care'), 'pet-care');
  assert.throws(() => assertUsableSlug(''), HttpError);
  assert.throws(() => assertUsableSlug('con'), HttpError);
  assert.throws(() => assertUsableSlug('node_modules'), HttpError);
});

test('displayNameSchema blocks shell and path characters', () => {
  assert.equal(parseInput(displayNameSchema, ' Pet Care '), 'Pet Care');
  for (const bad of ['', '../etc', 'a&b', 'a;rm', 'a"b', '$(x)', 'x'.repeat(61)]) {
    assert.throws(() => parseInput(displayNameSchema, bad), HttpError, bad);
  }
});

test('toStandardFileName builds upper snake case names', () => {
  assert.equal(toStandardFileName('Feature Flags'), 'FEATURE_FLAGS');
  assert.equal(toStandardFileName('CI / CD'), 'CI_CD');
});
