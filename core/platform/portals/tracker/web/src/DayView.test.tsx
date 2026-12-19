import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Day, Session, Shot } from './api.ts';
import { appParts, DayView, mayDelete } from './DayView.tsx';
import { MonthPlaces } from './MonthPlaces.tsx';
import { at, claim, click, confirm, H, interval, line, MIN, oneDay, open, showTables, tracked } from './test/fixtures.ts';

const SHOT = 'DELETE screenshots/s1';
const shot = (extra: Partial<Shot> = {}): Shot => ({ id: 's1', session: 'x', takenAt: at('2026-03-06', 9) + MIN, screen: 0, width: 1600, height: 900, blurred: false, webcam: false, deletableUntil: Date.now() + H, activity: 90, ...extra });
const session = (extra: Partial<Session> = {}): Session => ({
  id: 'x', startedAt: at('2026-03-06', 9), endedAt: at('2026-03-06', 11), endReason: null, project: 'Website', task: 'Homepage', note: '', activeMs: 2 * H, idleMs: 0, keys: 1200, clicks: 300, ...extra,
});
function show(day: Partial<Day>, own = true, routes: Record<string, unknown> = {}) {
  const onChange = vi.fn();
  const view = open(<DayView day="2026-03-06" person="asha@acme.com" own={own} onChange={onChange} />, tracked(), { 'GET day': oneDay(day), ...routes });
  return { ...view, onChange };
}

test('a day with nothing says so, and a day whose details are gone keeps its hours', async () => {
  show({ detailsGone: true, day: line('2026-03-06', { name: 'Founders day' }) });
  expect(await screen.findByText('Nothing was recorded on this day.')).toBeInTheDocument();
  expect(screen.getByText('No screenshots on this day.')).toBeInTheDocument();
  expect(screen.getByText(/^The details of this day were deleted/)).toBeInTheDocument();
  expect(screen.getByText('Founders day')).toBeInTheDocument();
});

test('sessions, activity, apps, claims and places of a day', async () => {
  show({
    sessions: [session(), session({ id: 'y', endedAt: null, project: '', task: '' })], apps: [{ name: 'Editor', ms: H }], claims: [claim({ from: '' })],
    intervals: [interval({ apps: [{ name: 'Editor', title: 'index.html', ms: MIN }, { name: 'Mail', ms: MIN }] })],
    places: [{ id: 'p', day: '2026-03-06', at: at('2026-03-06', 9), latitude: 52.52, longitude: 13.405, accuracy: 40, kind: 'attendance' }],
    attendance: { at: at('2026-03-06', 8), status: 'remote', label: 'Working remotely', note: 'Back at noon' },
  });
  const table = await screen.findByRole('table', { name: 'Sessions' });
  expect(table).toHaveTextContent('Website · Homepage');
  expect(table).toHaveTextContent(/– now/);
  expect(table).toHaveTextContent('No project');
  showTables();
  expect(screen.getByRole('row', { name: 'Editor 1 h' })).toBeInTheDocument();
  expect(screen.getByText(/^Working remotely · .* · Back at noon$/)).toBeInTheDocument();
  expect(screen.getByText(/· attendance ·/)).toBeInTheDocument();
  expect(screen.getByText('1 window title')).toBeInTheDocument();
  expect(screen.getByText(/Editor: index\.html/)).toBeInTheDocument();
  expect(screen.getByText('45 min · Visit at Globex')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /52\.5200, 13\.4050/ })).toHaveAttribute('href', expect.stringContaining('mlat=52.52&mlon=13.405'));
});

test('a person pages through their screenshots and deletes one', async () => {
  const { api, sent, onChange } = show({
    screenshots: [shot(), shot({ id: 's3', takenAt: at('2026-03-06', 9) + 2 * MIN }), shot({ id: 's2', screen: 1, blurred: true, webcam: true, activity: null, deletableUntil: null, takenAt: at('2026-03-06', 20) })], intervals: [interval()],
  }, true, { [SHOT]: { status: 500, body: { error: 'Not now' } } });
  const [list, evening] = await screen.findAllByRole('list', { name: /^Screenshots, / }) as [HTMLElement, HTMLElement];
  expect(list).toHaveTextContent('90% activity');
  expect(list.querySelector('img')).toHaveAttribute('src', expect.stringContaining('size=thumb'));
  expect(evening).toHaveTextContent('screen 2 · blurred · with camera');
  fireEvent.click(within(list).getAllByRole('button')[0]!);
  const viewer = await screen.findByRole('dialog');
  expect(within(viewer).getByRole('img')).toHaveAttribute('src', '/api/o/acme/screenshots/s1?person=asha%40acme.com');
  click('Next screenshot');
  click('Next screenshot');
  expect(screen.getByText('3 of 3')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  click('Previous screenshot');
  click('Previous screenshot');
  for (const [key, text] of [['ArrowLeft', '1 of 3'], ['ArrowRight', '2 of 3'], ['ArrowRight', '3 of 3'], ['ArrowRight', '3 of 3'], ['a', '3 of 3'], ['ArrowLeft', '2 of 3'], ['ArrowLeft', '1 of 3']] as const) {
    fireEvent.keyDown(viewer, { key });
    expect(screen.getByText(text)).toBeInTheDocument();
  }
  click('Close');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(within(list).getAllByRole('button')[0]!);
  click('Delete');
  await confirm('Cancel');
  click('Delete');
  await confirm('Delete');
  expect(await screen.findByText('Not now')).toBeInTheDocument();
  api.set('DELETE /api/o/acme/screenshots/s1', {});
  click('Delete');
  await confirm('Delete');
  await waitFor(() => expect(onChange).toHaveBeenCalled());
  expect(sent(SHOT).at(-1)!.query.get('person')).toBe('asha@acme.com');
});

test('somebody else’s screenshots are shown only when asked for, because every look is written down', async () => {
  show({ screenshots: [shot()] }, false);
  expect(await screen.findByText(/Asha Rao can see who looked at their screenshots/)).toBeInTheDocument();
  expect(document.querySelector('img')).toBeNull();
  click('Show screenshots');
  expect(screen.getByRole('list', { name: /^Screenshots, / })).toBeInTheDocument();
});

test('works out the apps and who may delete it', () => {
  expect(appParts([{ name: 'Editor', ms: MIN }, { name: 'Mail', ms: 3 * MIN }, { name: 'Editor', ms: MIN }])).toEqual([{ label: 'Mail', value: 3 }, { label: 'Editor', value: 2 }]);
  expect(appParts(Array.from({ length: 9 }, (_, i) => ({ name: `App ${i}`, ms: (10 - i) * MIN }))).at(-1)).toEqual({ label: 'Everything else', value: 5 });
  expect([mayDelete(shot({ deletableUntil: 5 }), true, oneDay(), 6), mayDelete(shot(), false, oneDay({ mayDelete: false })), mayDelete(shot({ deletableUntil: null }), false, oneDay())]).toEqual([false, false, true]);
});

test('the places of a month, the newest day first', async () => {
  const place = { at: at('2026-03-06', 9), latitude: 1, longitude: 2, accuracy: 10, kind: 'track' };
  open(<MonthPlaces query={{ from: '2026-03-01', to: '2026-03-31' }} />, tracked(), { 'GET places': { places: [{ ...place, id: 'a', day: '2026-03-06' }, { ...place, id: 'b', day: '2026-03-07' }], timeZone: 'UTC' } });
  expect((await screen.findAllByRole('heading')).map((h) => h.textContent)).toEqual([expect.stringContaining('7'), expect.stringContaining('6')]);
  expect(screen.getByText('Times are in UTC.')).toBeInTheDocument();
});
