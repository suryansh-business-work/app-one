import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { API, definition, member, owner } from './fixtures.ts';
import { parseSteps, Sequences, stepSummary } from './Sequences.tsx';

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
