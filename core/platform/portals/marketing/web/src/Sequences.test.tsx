import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, definition, member, owner } from './fixtures.ts';
import { parseSteps, Sequences, stepSummary } from './Sequences.tsx';

// Long dialog flows: room for a slow machine running every test file at once.
vi.setConfig({ testTimeout: 30_000 });

const steps = JSON.stringify([{ kind: 'email', subject: 'Hi {name}', body: 'Hello' }, { kind: 'wait', waitDays: 3 }, { kind: 'task', body: 'Say hi' }]);
const welcome = record({ name: 'Welcome', steps, dailyLimit: 50, quietStart: 21, quietEnd: 9, stopOnReply: true, active: true }, { id: 's1' });
const page = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 100 });
const overview = { items: [{ id: 's1', sentToday: 7, counts: { active: 4, done: 2 } }] };

describe('Sequences', () => {
  it('reads and describes steps', () => {
    expect(parseSteps('not json')).toEqual([]);
    expect(parseSteps(steps).map(stepSummary)).toEqual(['Email: Hi {name}', 'Wait 3 days', 'DM by hand']);
  });

  it('says when there are none', async () => {
    mockApi({ [`GET ${API}/m/sequences`]: page([]), [`GET ${API}/sequences/overview`]: { items: [] } });
    renderPage(<Sequences title="Sequences" />, { definition, session: member });
    expect(await screen.findByText('No sequences yet. Create one to start reaching your contacts.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New sequence' })).not.toBeInTheDocument();
  });

  it('shows the day so far, read-only for a member', async () => {
    mockApi({ [`GET ${API}/m/sequences`]: page([welcome]), [`GET ${API}/sequences/overview`]: overview });
    renderPage(<Sequences title="Sequences" />, { definition, session: member });
    expect(await screen.findByText(/7 of 50 sends today/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Enroll contacts' })).not.toBeInTheDocument();
  });

  it('checks the steps of a new sequence and saves it switched off', async () => {
    const api = mockApi({ [`GET ${API}/m/sequences`]: page([]), [`GET ${API}/sequences/overview`]: { items: [] }, [`POST ${API}/m/sequences`]: welcome });
    renderPage(<Sequences title="Sequences" />, { definition, session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'New sequence' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create sequence' }));
    expect(await within(dialog).findByText('Give the sequence a name.')).toBeInTheDocument();
    expect(within(dialog).getByText('Add at least one step.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Welcome');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add email' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create sequence' }));
    expect(await within(dialog).findByText('Write the subject.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Step 1 subject'), 'Hi');
    await userEvent.type(within(dialog).getByLabelText('Step 1 message'), 'Hello there');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add wait' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create sequence' }));
    expect(await within(dialog).findByText('A sequence cannot end with a wait.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Remove step 2' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create sequence' }));
    await screen.findByRole('button', { name: 'New sequence' });
    const sent = api.to(`POST ${API}/m/sequences`)[0]?.body as { values: Record<string, unknown> };
    expect(sent.values).toMatchObject({ name: 'Welcome', active: false, dailyLimit: 50, quietStart: 21, quietEnd: 9, stopOnReply: true });
    expect(JSON.parse(sent.values.steps as string)).toEqual([{ kind: 'email', subject: 'Hi', body: 'Hello there' }]);
  });

  it('counts, then enrolls contacts', async () => {
    const api = mockApi({
      [`GET ${API}/m/sequences`]: page([welcome]),
      [`GET ${API}/sequences/overview`]: overview,
      [`POST ${API}/sequences/s1/enroll`]: (c: { body: unknown }) => ((c.body as { dryRun?: boolean }).dryRun ? { enrolled: 5, already: 0, skipped: 1, dryRun: true } : { enrolled: 5, already: 2, skipped: 1, dryRun: false }),
    });
    renderPage(<Sequences title="Sequences" />, { definition, session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Enroll contacts' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('City (optional)'), 'Pune');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Count them' }));
    expect(await within(dialog).findByText('5 contacts would be enrolled now.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Enroll' }));
    expect(await within(dialog).findByText('5 enrolled, 2 already in the sequence, 1 not taken.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/sequences/s1/enroll`).at(-1)?.body).toMatchObject({ stage: 'new', city: 'Pune' });
  });

  it('marks a DM done with a note', async () => {
    const dm = record({ title: 'Asha · Welcome, step 3', kind: 'dm', status: 'open', body: 'Say hi', link: 'https://www.instagram.com/asha/' }, { id: 't1' });
    const api = mockApi({ [`GET ${API}/m/sequences`]: page([]), [`GET ${API}/sequences/overview`]: { items: [] }, [`GET ${API}/m/tasks`]: page([dm]), [`POST ${API}/tasks/t1/complete`]: { task: dm } });
    renderPage(<Sequences title="Sequences" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('tab', { name: 'DM tasks' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Mark done' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByLabelText('Note (optional)'));
    await userEvent.paste('x'.repeat(501));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark done' }));
    expect(await within(dialog).findByText('Keep the note under 500 characters.')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Note (optional)'));
    await userEvent.type(within(dialog).getByLabelText('Note (optional)'), 'Sent');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark done' }));
    await screen.findByText('Asha · Welcome, step 3');
    expect(api.to(`POST ${API}/tasks/t1/complete`)[0]?.body).toEqual({ note: 'Sent' });
  });

  it('says when no DM waits', async () => {
    mockApi({ [`GET ${API}/m/sequences`]: page([]), [`GET ${API}/sequences/overview`]: { items: [] }, [`GET ${API}/m/tasks`]: page([]) });
    renderPage(<Sequences title="Sequences" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('tab', { name: 'DM tasks' }));
    expect(await screen.findByText('No DMs to send right now.')).toBeInTheDocument();
  });
});

const choose = async (scope: HTMLElement, label: string, option: string) => {
  await userEvent.click(within(scope).getByLabelText(label));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

describe('Sequences, more', () => {
  it('describes every kind of step and ignores broken steps', () => {
    expect(parseSteps(undefined)).toEqual([]);
    expect(parseSteps(' ')).toEqual([]);
    expect(parseSteps('{"kind":"email"}')).toEqual([]);
    expect(stepSummary({ kind: 'email' })).toBe('Email: ');
    expect(stepSummary({ kind: 'whatsapp', template: 'hello' })).toBe('WhatsApp: hello');
    expect(stepSummary({ kind: 'whatsapp' })).toBe('WhatsApp: ');
    expect(stepSummary({ kind: 'wait', waitDays: 1 })).toBe('Wait 1 day');
    expect(stepSummary({ kind: 'wait' })).toBe('Wait 0 days');
  });

  it('shows errors loading sequences and DM tasks', async () => {
    mockApi({
      [`GET ${API}/m/sequences`]: { status: 500, body: { error: 'Sequences are down' } },
      [`GET ${API}/sequences/overview`]: { items: [] },
      [`GET ${API}/m/tasks`]: { status: 500, body: { error: 'Tasks are down' } },
    });
    renderPage(<Sequences title="Sequences" />, { definition, session: member });
    expect(await screen.findByText('Sequences are down')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'DM tasks' }));
    expect(await screen.findByText('Tasks are down')).toBeInTheDocument();
  });

  it('treats an empty answer as nothing to show', async () => {
    mockApi({ [`GET ${API}/m/sequences`]: null, [`GET ${API}/sequences/overview`]: null, [`GET ${API}/m/tasks`]: null });
    renderPage(<Sequences title="Sequences" />, { definition, session: member });
    expect(await screen.findByText('No sequences yet. Create one to start reaching your contacts.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'DM tasks' }));
    expect(await screen.findByText('No DMs to send right now.')).toBeInTheDocument();
  });

  it('shows defaults for a bare, switched-off sequence to a member', async () => {
    const bare = record({ name: 'Bare', description: 'Cold leads' }, { id: 's2' });
    mockApi({ [`GET ${API}/m/sequences`]: page([bare]), [`GET ${API}/sequences/overview`]: { items: [{ id: 's2', sentToday: 0, counts: {} }] } });
    renderPage(<Sequences title="Sequences" />, { definition, session: member });
    expect(await screen.findByText('0 steps · 0 of 50 sends today · quiet 21:00 to 9:00')).toBeInTheDocument();
    expect(screen.getByText('Cold leads')).toBeInTheDocument();
    expect(screen.getByText('Off')).toBeInTheDocument();
  });

  it('switches a sequence on and off and shows a failed switch', async () => {
    const off = record({ name: 'Off one', steps: JSON.stringify([{ kind: 'task', body: 'x' }]), active: false }, { id: 's3' });
    let fail = true;
    const api = mockApi({
      [`GET ${API}/m/sequences`]: page([welcome, off]),
      [`GET ${API}/sequences/overview`]: overview,
      [`POST ${API}/sequences/s1/switch`]: () => (fail ? { status: 409, body: { error: 'Add a sender first' } } : { sequence: welcome }),
    });
    renderPage(<Sequences title="Sequences" />, { definition, session: owner });
    expect(await screen.findByText('1 step · 0 of 50 sends today · quiet 21:00 to 9:00')).toBeInTheDocument();
    expect(screen.getByText('Off')).toBeInTheDocument();
    const on = screen.getByRole('switch', { name: 'On' });
    await userEvent.click(on);
    expect(await screen.findByText('Add a sender first')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Add a sender first')).toBeNull();
    fail = false;
    await userEvent.click(on);
    await waitFor(() => expect(api.to(`GET ${API}/sequences/overview`).length).toBeGreaterThanOrEqual(2));
    expect(api.to(`POST ${API}/sequences/s1/switch`).at(-1)?.body).toEqual({ active: false });
  });

  it('edits every kind of step and saves the sequence', async () => {
    const api = mockApi({ [`GET ${API}/m/sequences`]: page([welcome]), [`GET ${API}/sequences/overview`]: overview, [`PUT ${API}/m/sequences/s1`]: welcome });
    renderPage(<Sequences title="Sequences" />, { definition, session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Edit Welcome')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Description'), 'For new people');
    await choose(dialog, 'Step 3 kind', 'WhatsApp');
    await userEvent.type(within(dialog).getByLabelText('Step 3 template'), 'welcome_1');
    await userEvent.type(within(dialog).getByLabelText('Step 3 values'), 'Asha{Enter}Pune');
    await userEvent.clear(within(dialog).getByLabelText('Step 3 values'));
    await userEvent.type(within(dialog).getByLabelText('Step 3 values'), 'Asha');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add dm by hand' }));
    await userEvent.type(within(dialog).getByLabelText('Step 4 message'), 'Ping');
    const days = within(dialog).getByLabelText('Step 2 days');
    await userEvent.clear(days);
    expect(days).toHaveValue(null);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter a whole number of days from 1 to 60.')).toBeInTheDocument();
    await userEvent.type(days, '4');
    const limit = within(dialog).getByLabelText('Sends a day');
    await userEvent.clear(limit);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter a whole number from 1 to 500.')).toBeInTheDocument();
    await userEvent.type(limit, '20');
    await choose(dialog, 'Quiet from', '22:00');
    await choose(dialog, 'Quiet until', '8:00');
    await userEvent.click(within(dialog).getByRole('switch', { name: 'Stop when the contact replies' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`PUT ${API}/m/sequences/s1`)).toHaveLength(1));
    const values = (api.to(`PUT ${API}/m/sequences/s1`)[0]?.body as { values: Record<string, unknown> }).values;
    expect(values).toMatchObject({ description: 'For new people', dailyLimit: 20, quietStart: 22, quietEnd: 8, stopOnReply: false });
    expect(JSON.parse(values.steps as string)).toEqual([
      { kind: 'email', subject: 'Hi {name}', body: 'Hello' }, { kind: 'wait', waitDays: 4 },
      { kind: 'whatsapp', template: 'welcome_1', params: ['Asha'] }, { kind: 'task', body: 'Ping' },
    ]);
  });

  it('stops adding steps at the limit and can be closed', async () => {
    const full = record({ name: 'Full', steps: JSON.stringify(Array.from({ length: 20 }, () => ({ kind: 'task', body: 'x' }))) }, { id: 's4' });
    mockApi({ [`GET ${API}/m/sequences`]: page([full]), [`GET ${API}/sequences/overview`]: { items: [] } });
    renderPage(<Sequences title="Sequences" />, { definition, session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Add email' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('counts one contact, shows a failed count, enrolls without a city and closes when done', async () => {
    let fail = true;
    const api = mockApi({
      [`GET ${API}/m/sequences`]: page([welcome]),
      [`GET ${API}/sequences/overview`]: overview,
      [`POST ${API}/sequences/s1/enroll`]: (c: { body: unknown }) => {
        if (!(c.body as { dryRun?: boolean }).dryRun) return { enrolled: 1, already: 0, skipped: 0, dryRun: false };
        return fail ? { status: 500, body: { error: 'Counting failed' } } : { enrolled: 1, already: 0, skipped: 0, dryRun: true };
      },
    });
    renderPage(<Sequences title="Sequences" />, { definition, session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Enroll contacts' }));
    let dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await userEvent.click(screen.getByRole('button', { name: 'Enroll contacts' }));
    dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Count them' }));
    expect(await within(dialog).findByText('Counting failed')).toBeInTheDocument();
    fail = false;
    await choose(dialog, 'Stage', 'Replied');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Count them' }));
    expect(await within(dialog).findByText('1 contact would be enrolled now.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('City (optional)'), ' ');
    expect(within(dialog).queryByText('1 contact would be enrolled now.')).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Enroll' }));
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.to(`POST ${API}/sequences/s1/enroll`).at(-1)?.body).toEqual({ stage: 'replied', tz: expect.any(Number) });
  });

  it('enrolls everyone of a saved audience', async () => {
    const api = mockApi({
      [`GET ${API}/m/sequences`]: page([welcome]), [`GET ${API}/sequences/overview`]: overview, [`GET ${API}/m/audiences`]: page([record({ name: 'Regulars' }, { id: 'u1' })]),
      [`POST ${API}/sequences/s1/enroll`]: { enrolled: 3, already: 0, skipped: 0, dryRun: true },
    });
    renderPage(<Sequences title="Sequences" />, { definition, session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Enroll contacts' }));
    const dialog = screen.getByRole('dialog');
    await choose(dialog, 'Audience', 'Regulars');
    expect(within(dialog).queryByLabelText('Stage')).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Count them' }));
    expect(await within(dialog).findByText('3 contacts would be enrolled now.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/sequences/s1/enroll`)[0]?.body).toEqual({ audience: 'u1', dryRun: true, tz: expect.any(Number) });
  });

  it('shows a DM without a profile link and closes the done dialog', async () => {
    const dm = record({ title: 'Ravi · step 2', kind: 'dm', status: 'open', body: 'Say hi' }, { id: 't2' });
    mockApi({ [`GET ${API}/m/sequences`]: page([]), [`GET ${API}/sequences/overview`]: { items: [] }, [`GET ${API}/m/tasks`]: page([dm]) });
    renderPage(<Sequences title="Sequences" />, { definition, session: member });
    await userEvent.click(await screen.findByRole('tab', { name: 'DM tasks' }));
    expect(await screen.findByText('Ravi · step 2')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open profile' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Mark done' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});

describe('Sequences, writing the steps', () => {
  const open = async (list: object[]) => {
    const api = mockApi({
      [`GET ${API}/m/sequences`]: page([record({ name: 'Welcome', steps: JSON.stringify(list) }, { id: 's1' })]), [`GET ${API}/sequences/overview`]: overview, [`PUT ${API}/m/sequences/s1`]: welcome,
      [`POST ${API}/sequences/draft`]: { status: 503, body: { error: 'AI is away' } },
    });
    renderPage(<Sequences title="Sequences" />, { definition, session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    return { api, dialog: screen.getByRole('dialog') };
  };
  const press = (dialog: HTMLElement, name: string) => userEvent.click(within(dialog).getByRole('button', { name }));

  it('moves steps up and down', async () => {
    const { api, dialog } = await open([{ kind: 'email', subject: 'One', body: 'a' }, { kind: 'task', body: 'b' }, { kind: 'task', body: 'c' }]);
    expect(within(dialog).getByRole('button', { name: 'Move step 1 up' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Move step 3 down' })).toBeDisabled();
    await press(dialog, 'Move step 3 up');
    await press(dialog, 'Move step 1 down');
    await press(dialog, 'Save');
    await waitFor(() => expect(api.to(`PUT ${API}/m/sequences/s1`)).toHaveLength(1));
    const { values } = api.to(`PUT ${API}/m/sequences/s1`)[0]!.body as { values: { steps: string } };
    expect((JSON.parse(values.steps) as Array<{ body: string }>).map((s) => s.body)).toEqual(['c', 'a', 'b']);
  });

  it('lets AI write an email and a direct message', async () => {
    const { api, dialog } = await open([{ kind: 'email', subject: 'One', body: 'a' }, { kind: 'wait', waitDays: 2 }, { kind: 'task', body: 'b' }]);
    await press(dialog, 'Write with AI: step 3');
    await press(dialog, 'Close AI for step 3');
    await press(dialog, 'Write with AI: step 3');
    expect(within(dialog).getByRole('button', { name: 'Write it' })).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('What step 3 is about'), 'The menu');
    await press(dialog, 'Write it');
    expect(await within(dialog).findByText('AI is away')).toBeInTheDocument();
    api.set(`POST ${API}/sequences/draft`, { subject: '', body: 'Hello {name}' });
    await press(dialog, 'Write it');
    await waitFor(() => expect(within(dialog).getByLabelText('Step 3 message')).toHaveValue('Hello {name}'));
    expect(api.to(`POST ${API}/sequences/draft`)[0]?.body).toEqual({ kind: 'task', about: 'The menu', sequence: 'Welcome', before: ['One\na'] });
    api.set(`POST ${API}/sequences/draft`, { subject: 'New menu', body: 'Have a look' });
    await press(dialog, 'Write with AI: step 1');
    await userEvent.type(within(dialog).getByLabelText('What step 1 is about'), 'The menu');
    await press(dialog, 'Write it');
    await waitFor(() => expect(within(dialog).getByLabelText('Step 1 subject')).toHaveValue('New menu'));
    expect(within(dialog).getByLabelText('Step 1 message')).toHaveValue('Have a look');
  });
});

describe('Sequences, saved steps missing parts', () => {
  it('opens steps saved without their fields as empty fields', async () => {
    const partial = record({ name: 'Partial', steps: JSON.stringify([{ kind: 'email' }, { kind: 'whatsapp' }, { kind: 'wait' }]) }, { id: 's5' });
    mockApi({ [`GET ${API}/m/sequences`]: page([partial]), [`GET ${API}/sequences/overview`]: { items: [] } });
    renderPage(<Sequences title="Sequences" />, { definition, session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByLabelText('Step 1 subject')).toHaveValue('');
    expect(within(dialog).getByLabelText('Step 1 message')).toHaveValue('');
    expect(within(dialog).getByLabelText('Step 2 template')).toHaveValue('');
    expect(within(dialog).getByLabelText('Step 2 values')).toHaveValue('');
    expect(within(dialog).getByLabelText('Step 3 days')).toHaveValue(null);
  });
});
