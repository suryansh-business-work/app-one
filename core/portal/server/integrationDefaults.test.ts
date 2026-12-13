import assert from 'node:assert/strict';
import { test } from 'node:test';
import { becomesDefaultOnEnable, inUseOf, makeDefault, repairSlot, slotStatus, type SlotMember } from './integrationDefaults.ts';

const member = (id: string, enabled: boolean, isDefault: boolean, since = 0): SlotMember => ({ id, enabled, isDefault, since });

test('making an integration the default clears the others and turns it on', () => {
  const after = makeDefault([member('aisensy', true, true, 1), member('wati', false, false, 2)], 'wati');
  assert.deepEqual(after.map((m) => [m.id, m.enabled, m.isDefault]), [['aisensy', true, false], ['wati', true, true]]);
  assert.equal(after.filter((m) => m.isDefault).length, 1);
  const fresh = makeDefault([member('postal', true, true)], 'resend');
  assert.deepEqual(fresh.filter((m) => m.isDefault).map((m) => m.id), ['resend']);
});

test('activating in a slot without a default makes it the default; otherwise not', () => {
  assert.equal(becomesDefaultOnEnable([], 'postal'), true);
  assert.equal(becomesDefaultOnEnable([member('postal', false, false)], 'postal'), true);
  assert.equal(becomesDefaultOnEnable([member('postal', true, true), member('resend', false, false)], 'resend'), false);
  // Re-enabling the default itself keeps it the default.
  assert.equal(becomesDefaultOnEnable([member('postal', false, true)], 'postal'), true);
});

test('in use is the default that is active; a default turned off leaves the slot unused', () => {
  assert.equal(inUseOf([member('postal', true, true), member('resend', true, false)]), 'postal');
  assert.equal(inUseOf([member('postal', false, true), member('resend', true, false)]), null);
  assert.equal(slotStatus([member('postal', false, true)]), 'default-off');
  assert.equal(slotStatus([member('postal', true, true)]), 'in-use');
  assert.equal(slotStatus([member('postal', true, false)]), 'none');
  assert.equal(slotStatus([]), 'none');
});

test('repair keeps only the oldest default, or picks the oldest active one', () => {
  assert.deepEqual(repairSlot([member('a', true, true, 5), member('b', true, true, 1), member('c', false, true, 3)]), { set: null, clear: ['a', 'c'] });
  assert.deepEqual(repairSlot([member('a', true, false, 5), member('b', true, false, 1), member('c', false, false, 0)]), { set: 'b', clear: [] });
  // Ties go to catalog order.
  assert.deepEqual(repairSlot([member('wati', true, false, 1), member('aisensy', true, false, 1)], ['aisensy', 'wati']), { set: 'aisensy', clear: [] });
  assert.deepEqual(repairSlot([member('a', false, false)]), { set: null, clear: [] });
  assert.deepEqual(repairSlot([member('a', false, true)]), { set: null, clear: [] }, 'a default that is off stays the default');
});
