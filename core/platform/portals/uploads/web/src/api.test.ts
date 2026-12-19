import { kindLabel, nameOf, visibilityLabel } from './api.ts';

test('what has no name of its own shows as it is', () => {
  expect([kindLabel('image'), kindLabel('hologram')]).toEqual(['Image', 'hologram']);
  expect([visibilityLabel('team'), visibilityLabel('guests')]).toEqual(['Team', 'guests']);
  expect(nameOf({}, 'x@acme.com')).toBe('x@acme.com');
});
