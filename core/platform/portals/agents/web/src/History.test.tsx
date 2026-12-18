/** Runs, the event log with the AI tools, and the settings. */
import { mockApi } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, bot, line, logRow, member, renderAt, run } from './fixtures.tsx';
import { EventLog } from './Log.tsx';
import { Runs } from './Runs.tsx';
import { Settings } from './Settings.tsx';

const RUNS = `GET ${API}/runs`;
const RUN = `GET ${API}/runs/r1`;
const STOP = `POST ${API}/runs/r1/cancel`;
const runs = { items: [run(), run({ id: 'r2', name: '', status: 'failed', error: 'No template', startedBy: 'person', starter: 'max@acme.com' })], total: 2, counts: { 'waiting-reply': 1, failed: 1 } };
/** What the table exports as CSV. */
async function exported(): Promise<string> {
  let file: Blob | undefined;
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (b: Blob) => { file = b; return 'blob:x'; }, revokeObjectURL: () => {} }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  await userEvent.click(screen.getByRole('button', { name: /^Export/ }));
  await userEvent.click(screen.getByRole('menuitem', { name: /^CSV: this page/ }));
  await waitFor(() => expect(file).toBeDefined());
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(file!);
  });
}
const pick = async (field: string, option: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: field }));
  await userEvent.click(screen.getByRole('option', { name: option }));
};

describe('the runs', () => {
  it('are listed by status and bot', async () => {
    const api = mockApi({ [RUNS]: runs, [`GET ${API}/bots`]: { items: [bot()] } });
    renderAt(<Runs title="Runs" />);
    const table = within(await screen.findByRole('table', { name: 'Runs' }));
    expect(await table.findByText('Waiting for an answer')).toBeInTheDocument();
    expect(table.getByText('No template')).toBeInTheDocument();
    expect(table.getByText('max@acme.com')).toBeInTheDocument();
    expect(table.getByText('Their message')).toBeInTheDocument();
    const csv = await exported();
    expect(csv).toContain("Front desk,'+919876543210,Failed,No template,max@acme.com");
    expect(screen.getByRole('tab', { name: 'All (2)' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Going on (1)' }));
    await pick('Bot', 'Front desk');
    await waitFor(() => expect(Object.fromEntries(api.to(RUNS).at(-1)!.query)).toEqual({ status: 'active', bot: 'b1', page: '1', pageSize: '25' }));
  });

  it('open with their answers and conversation, and are stopped', async () => {
    const api = mockApi({ [RUNS]: runs, [RUN]: { run: run(), answers: [{ name: 'order', value: '1204' }], lines: [line(1)] }, [STOP]: { status: 422, body: { error: 'This run is over already.' } } });
    renderAt(<Runs title="Runs" />);
    fireEvent.click(await screen.findByText('Waiting for an answer'));
    const drawer = within(await screen.findByRole('dialog'));
    expect(await drawer.findByText('1204')).toBeInTheDocument();
    expect(drawer.getByText('Message 1')).toBeInTheDocument();
    expect(drawer.getByRole('link', { name: 'Open the chat' })).toHaveAttribute('href', '/o/acme/chats?chat=c1');
    const stop = async (answer: string) => {
      await userEvent.click(await drawer.findByRole('button', { name: 'Stop the run' }));
      const sure = await screen.findByRole('dialog', { name: 'Stop this run?' });
      await userEvent.click(within(sure).getByRole('button', { name: answer }));
      await waitFor(() => expect(screen.queryByText('The bot says nothing more in this run.')).toBeNull());
    };
    await stop('Cancel');
    expect(api.to(STOP)).toHaveLength(0);
    await stop('Stop');
    expect(await screen.findByText('This run is over already.')).toBeInTheDocument();
    api.set(STOP, {});
    api.set(RUN, { run: run({ name: '', status: 'failed', error: 'It broke', test: true }), answers: [], lines: [] });
    await stop('Stop');
    expect(await drawer.findByText('It broke')).toBeInTheDocument();
    expect(drawer.getByText('Test')).toBeInTheDocument();
    expect(drawer.queryByRole('button', { name: 'Stop the run' })).toBeNull();
    await waitFor(() => expect(api.to(RUNS).length).toBeGreaterThan(1));
    await userEvent.click(await drawer.findByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.getByLabelText('address').textContent).toBe('/o/acme'));
  });

  it('say when one cannot be read', async () => {
    mockApi({ [RUNS]: runs, [RUN]: { status: 404, body: { error: 'No such run.' } } });
    renderAt(<Runs title="Runs" />, '/o/acme/runs?run=r1');
    expect(await screen.findByText('No such run.')).toBeInTheDocument();
  });
});

describe('the event log', () => {
  it('shows what happened with links to the run and the chat', async () => {
    const api = mockApi({ [`GET ${API}/log`]: { items: [
      logRow(), logRow({ id: 'l2', type: 'odd', run: '', botName: '', name: '' }), logRow({ id: 'l3', type: 'failed', run: '', name: '', phone: '' })], total: 3 } });
    renderAt(<EventLog title="Event log" />, '/o/acme/log', member);
    const table = within(await screen.findByRole('table', { name: 'Bot events' }));
    expect(await table.findByText('Bot started')).toBeInTheDocument();
    expect(table.getByText('odd')).toBeInTheDocument();
    expect(table.getByRole('link', { name: 'Front desk' })).toHaveAttribute('href', '/o/acme/runs?run=r1');
    expect(table.getByRole('link', { name: 'Ravi' })).toHaveAttribute('href', '/o/acme/chats?chat=c1');
    expect(table.getByRole('link', { name: '+919876543210' })).toBeInTheDocument();
    expect(table.getByRole('link', { name: 'Chat' })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
    const csv = await exported();
    expect(csv).toContain('Bot started,Hello,Front desk,Ravi');
    expect(csv).toContain(',odd,');
    expect(csv).toContain('+919876543210');
    await pick('What happened', 'Not answered');
    await waitFor(() => expect(api.to(`GET ${API}/log`).at(-1)!.query.get('type')).toBe('ignored'));
  });

  it('shows admins what AI assistants did', async () => {
    const call = { id: 't1', at: '2026-12-10T10:00:00Z', tool: 'save_bot', reason: 'New prices', args: { module: 'bots' }, outcome: 'ok' };
    const api = mockApi({ [`GET ${API}/tool-log`]: { items: [call, { ...call, id: 't2', tool: 'get_bot', reason: null, outcome: 'failed: No such bot.' }], total: 2 } });
    renderAt(<EventLog title="Event log" />, '/o/acme/log?selectedtab=tools');
    const table = within(await screen.findByRole('table', { name: 'AI tool calls' }));
    fireEvent.click(await table.findByText('save_bot'));
    const drawer = within(await screen.findByRole('dialog', { name: /save_bot/ }));
    expect(drawer.getByText('New prices')).toBeInTheDocument();
    expect(drawer.getByLabelText('What it worked on')).toHaveTextContent('"module": "bots"');
    await userEvent.click(await drawer.findByRole('button', { name: /close/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(table.getByText('Failed')).toBeInTheDocument();
    await pick('Outcome', 'Failed');
    await waitFor(() => expect(api.to(`GET ${API}/tool-log`).at(-1)!.query.get('outcome')).toBe('failed'));
  });
});

describe('the settings', () => {
  const saved = { stopWords: ['stop'], startWords: ['start'], stopText: 'Bye', startText: 'Hi', takeoverHours: 4, version: 1 };
  const GET = `GET ${API}/bot-settings`;
  const PUT = `PUT ${API}/bot-settings`;

  it('are read by members', async () => {
    const api = mockApi({ [GET]: { status: 500, body: { error: 'Try later' } } });
    renderAt(<Settings title="Settings" />, '/o/acme/settings', member);
    expect(await screen.findByText('Try later')).toBeInTheDocument();
    api.set(GET, saved);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByLabelText('Answer to them')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('are changed by admins, with every problem shown', async () => {
    const api = mockApi({ [GET]: saved, [PUT]: { status: 422, body: { error: 'Some fields are not right.', fields: { stopText: 'Use at most 1000 characters.', startText: 'Too long.' } } } });
    renderAt(<Settings title="Settings" />);
    await userEvent.type(await screen.findByLabelText('Words that stop messages'), 'band{Enter}');
    await userEvent.type(screen.getByLabelText('Words that start messages again'), 'go{Enter}');
    await userEvent.type(screen.getByLabelText('Answer to them'), '!');
    await userEvent.type(screen.getByLabelText('Answer to those'), '!');
    const hours = screen.getByLabelText('Bots stay quiet after a person answers (hours)');
    const save = screen.getByRole('button', { name: 'Save' });
    fireEvent.change(hours, { target: { value: '' } });
    await userEvent.click(save);
    expect(screen.getByText('Enter a number of hours.')).toBeInTheDocument();
    fireEvent.change(hours, { target: { value: '6' } });
    await userEvent.click(save);
    expect(await screen.findByText('Use at most 1000 characters.')).toBeInTheDocument();
    expect(screen.getByText('Too long.')).toBeInTheDocument();
    expect(api.to(PUT)[0]!.body).toEqual({ stopWords: ['stop', 'band'], startWords: ['start', 'go'], stopText: 'Bye!', startText: 'Hi!', takeoverHours: 6, version: 1 });
    api.set(PUT, { status: 409, body: { error: 'Changed' } });
    await userEvent.click(save);
    expect(await screen.findByText(/Somebody else changed the settings/)).toBeInTheDocument();
    api.set(PUT, { ...saved, version: 2 });
    await userEvent.click(save);
    expect(await screen.findByText('The settings are saved.')).toBeInTheDocument();
    vi.stubGlobal('fetch', () => Promise.reject(new Error('No connection')));
    await userEvent.click(save);
    expect(await screen.findByText('No connection')).toBeInTheDocument();
  });
});
