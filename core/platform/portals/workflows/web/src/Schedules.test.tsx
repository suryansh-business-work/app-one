import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Schedule } from './api.ts';
import { admin, API, catalog, fill, member, pick } from './fixtures.ts';
import { Schedules } from './Schedules.tsx';

const LIST = `GET ${API}/flow-schedules`;
const PREVIEW = `GET ${API}/flow-schedules/preview`;
const CREATE = `POST ${API}/flow-schedules`;
const ONE = `${API}/flow-schedules/s1`;
const schedule = (id: string, over: Partial<Schedule> = {}): Schedule => ({
  id, workflow: 'w1', name: 'Morning', cron: '0 9 * * mon-fri', zone: 'Asia/Kolkata', inputs: { amount: 5 }, startsOn: '', endsOn: '', maxRuns: 0, runs: 4, enabled: true,
  nextAt: '2026-12-03T03:30:00Z', lastAt: '2026-12-02T03:30:00Z', lastRun: 'r1', note: '', version: 2, ...over,
});
const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

function show(items: Schedule[], routes: Record<string, unknown> = {}, mayManage = true) {
  const api = mockApi({
    [LIST]: { items, mayManage }, [PREVIEW]: { next: [{ at: '2026-12-03T03:30:00Z', local: '2026-12-03T09:00' }] }, [`GET ${API}/flow-catalog`]: catalog, ...routes,
  });
  renderPage(<Schedules title="Schedules" />, { session: mayManage ? admin : member });
  return api;
}

describe('schedules', () => {
  it('are listed in words', async () => {
    show([schedule('s1'), schedule('s2', { name: 'Once', workflow: 'gone', maxRuns: 10, lastRun: '', lastAt: null, nextAt: null, note: 'The workflow is paused.' })]);
    const table = within(await screen.findByRole('table', { name: 'Schedules' }));
    expect(table.getAllByText('mon, tue, wed, thu, fri at 09:00')).toHaveLength(2);
    expect(table.getByText('4 of 10')).toBeInTheDocument();
    expect(table.getByText('The workflow is paused.')).toBeInTheDocument();
    expect(table.getByRole('link', { name: 'Its workflow' })).toHaveAttribute('href', '/o/acme/workflows/gone');
    expect(await table.findByRole('link', { name: 'Lead triage' })).toBeInTheDocument();
  });

  it('can be empty or fail', async () => {
    const api = show([], { [LIST]: { status: 500, body: { error: 'Broken' } } });
    expect(await screen.findByText('Broken')).toBeInTheDocument();
    api.set(LIST, { items: [], mayManage: true });
    await userEvent.click(screen.getByRole('button', { name: /again|retry/i }));
    expect(await screen.findByText('No schedules yet.')).toBeInTheDocument();
  });

  it('are only to read for members', async () => {
    show([schedule('s1')], {}, false);
    expect(await screen.findByRole('switch', { name: 'Morning is on' })).toBeDisabled();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('are switched off and deleted', async () => {
    const api = show([schedule('s1')], { [`PUT ${ONE}`]: schedule('s1', { enabled: false }), [`DELETE ${ONE}`]: { ok: true } });
    await userEvent.click(await screen.findByRole('switch', { name: 'Morning is on' }));
    await waitFor(() => expect(api.to(LIST)).toHaveLength(2));
    expect(api.to(`PUT ${ONE}`)[0].body).toMatchObject({ name: 'Morning', enabled: false, version: 2 });
    for (const answer of ['Cancel', 'Delete']) {
      await userEvent.click(screen.getByRole('button', { name: 'Delete Morning' }));
      await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: answer }));
      await gone();
    }
    await waitFor(() => expect(api.to(LIST)).toHaveLength(3));
    expect(api.to(`DELETE ${ONE}`)).toHaveLength(1);
  });
});

describe('a schedule', () => {
  const open = async () => userEvent.click(await screen.findByRole('button', { name: 'New schedule' }));
  const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }));

  it('is made in words, with the inputs of its workflow', async () => {
    const api = show([], { [CREATE]: schedule('s1') });
    await open();
    fill(/^Name/, 'Weekly');
    await pick(/^Workflow/, 'Lead triage');
    fill(/Amount/, '7');
    await pick('Runs', 'On some weekdays');
    const days = within(screen.getByRole('group', { name: 'Days' }));
    for (const day of ['mon', 'tue', 'wed', 'thu']) await userEvent.click(days.getByRole('button', { name: day }));
    await userEvent.click(days.getByRole('button', { name: 'fri' }));
    expect(days.getByRole('button', { name: 'fri' })).toHaveAttribute('aria-pressed', 'true');
    fill('At', '17:30');
    fill('Time zone', 'Asia/Kolkata');
    expect(await screen.findByText('Next: 2026-12-03 09:00')).toBeInTheDocument();
    await waitFor(() => expect(Object.fromEntries(api.to(PREVIEW).at(-1)!.query)).toEqual({ cron: '30 17 * * fri', zone: 'Asia/Kolkata' }));
    fill('First day', '2026-12-10');
    fill('Last day', '2026-12-31');
    fill('Stop after so many runs', '3');
    await userEvent.click(screen.getByRole('checkbox', { name: 'On' }));
    await save();
    await gone();
    expect(api.to(CREATE)[0].body).toEqual({
      workflow: 'w1', name: 'Weekly', cron: '30 17 * * fri', zone: 'Asia/Kolkata', inputs: { amount: 7 }, startsOn: '2026-12-10', endsOn: '2026-12-31', maxRuns: 3, enabled: false, version: 0,
    });
  });

  it('can run every few minutes, hours, months or as written by hand', async () => {
    const api = show([], { [CREATE]: schedule('s1') });
    await open();
    fill(/^Name/, 'Often');
    await pick(/^Workflow/, 'Lead triage');
    fill(/Amount/, '7');
    await pick('Runs', 'Every few minutes');
    fill('Minutes between', '10');
    await pick('Runs', 'Every hour');
    fill('At minute', '20');
    await pick('Runs', 'Every month');
    fill('On day', '5');
    await pick('Runs', 'Written by hand');
    const cron = screen.getByLabelText('Minute, hour, day, month, weekday');
    expect(cron).toHaveValue('0 9 5 * *');
    fill('Minute, hour, day, month, weekday', '0 9 1 1 *');
    await save();
    await waitFor(() => expect(api.to(CREATE)[0].body).toMatchObject({ cron: '0 9 1 1 *' }));
  });

  it('says what is wrong', async () => {
    const api = show([], {
      [PREVIEW]: { status: 400, body: { error: 'No such time zone.' } }, [`GET ${API}/flow-catalog`]: { ...catalog, workflows: [] },
      [CREATE]: schedule('s1'),
    });
    await open();
    expect(screen.getByText('Make a workflow live first.')).toBeInTheDocument();
    expect(await screen.findByText('No such time zone.')).toBeInTheDocument();
    await save();
    for (const text of ['Give it a name.', 'Pick a workflow that is live.']) expect(await screen.findByText(text)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await gone();
    expect(api.to(LIST)).toHaveLength(1);
    expect(api.to(CREATE)).toHaveLength(0);
  });

  it('keeps its days in order and shows what the server refuses', async () => {
    const api = show([schedule('s1')], { [`PUT ${ONE}`]: { status: 422, body: { error: 'Check the fields.', fields: { cron: 'Not a time.', zone: 'Not a zone.' } } } });
    await userEvent.click(await screen.findByRole('button', { name: 'Change Morning' }));
    fill('First day', '2026-12-10');
    fill('Last day', '2026-12-09');
    await save();
    expect(await screen.findByText('The last day is before the first.')).toBeInTheDocument();
    fill('Last day', '2026-12-10');
    await save();
    expect(await screen.findByText('Not a zone.')).toBeInTheDocument();
    expect(screen.getByText('Not a time.')).toBeInTheDocument();
    expect(api.to(`PUT ${ONE}`)[0].body).toMatchObject({ startsOn: '2026-12-10', endsOn: '2026-12-10' });
    await pick('Runs', 'Written by hand');
    fill('Minute, hour, day, month, weekday', ' ');
    expect(await screen.findByText('Say when it runs.')).toBeInTheDocument();
  });

  it('is changed', async () => {
    const api = show([schedule('s1')], { [`PUT ${ONE}`]: schedule('s1') });
    await userEvent.click(await screen.findByRole('button', { name: 'Change Morning' }));
    expect(screen.getByRole('heading', { name: 'Change the schedule' })).toBeInTheDocument();
    expect(await screen.findByLabelText(/Amount/)).toHaveValue(5);
    fill(/^Name/, 'Early');
    await save();
    await gone();
    expect(api.to(`PUT ${ONE}`)[0].body).toMatchObject({ name: 'Early', version: 2 });
  });
});
