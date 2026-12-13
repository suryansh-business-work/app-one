import { mockApi, record, renderPage, type ApiCall } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Broadcasts } from './Broadcasts.tsx';
import { CRM, definition, M, member, pick, stages } from './fixtures.ts';
import { Reminders, urgency } from './Reminders.tsx';
import { Research } from './Research.tsx';

const candidate = record({ name: 'Green Studio', company: 'Green', leadType: 'business', phone: '9988776655', city: 'Pune', status: 'new' }, { id: 'c1' });

describe('Lead research', () => {
  it('shows new candidates, or says there are none', async () => {
    const api = mockApi({ [`GET ${M}/lead-research`]: { items: [], total: 0 } });
    renderPage(<Research title="Lead research" />, { session: member, definition });
    expect(await screen.findByText('No candidates here.')).toBeInTheDocument();
    expect(api.calls[0]?.query.get('f.status')).toBe('new');
  });

  it('adds a candidate to the CRM', async () => {
    const api = mockApi({ [`GET ${M}/lead-research`]: { items: [candidate], total: 1 }, [`POST ${CRM}/research/c1/promote`]: { lead: {}, candidate: {}, score: {} } });
    renderPage(<Research title="Lead research" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Add to CRM' }));
    expect(await screen.findByText('Added to the CRM.')).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/research/c1/promote`)[0]?.body).toEqual({ force: false });
  });

  it('offers to add anyway when the score does not qualify', async () => {
    const api = mockApi({
      [`GET ${M}/lead-research`]: { items: [candidate], total: 1 },
      [`POST ${CRM}/research/c1/promote`]: ({ body }: ApiCall) => ((body as { force: boolean }).force ? { lead: {}, candidate: {}, score: {} } : { status: 422, body: { error: 'Scored 40/100 (Warm). Needs at least 60.' } }),
    });
    renderPage(<Research title="Lead research" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Add to CRM' }));
    expect(await screen.findByText('Scored 40/100 (Warm). Needs at least 60.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add anyway' }));
    expect(await screen.findByText('Added to the CRM.')).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/research/c1/promote`).map((c) => c.body)).toEqual([{ force: false }, { force: true }]);
  });

  it('rejects with a reason under 300 characters', async () => {
    const api = mockApi({ [`GET ${M}/lead-research`]: { items: [candidate], total: 1 }, [`POST ${CRM}/research/c1/reject`]: { candidate: {} } });
    renderPage(<Research title="Lead research" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    const dialog = screen.getByRole('dialog');
    const note = within(dialog).getByLabelText('Reason (optional)');
    await userEvent.click(note);
    await userEvent.paste('x'.repeat(301));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    expect(await within(dialog).findByText('Keep the reason under 300 characters.')).toBeInTheDocument();
    await userEvent.clear(note);
    await userEvent.type(note, 'Closed down');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' }));
    await screen.findByRole('button', { name: 'Add candidate' });
    expect(api.to(`POST ${CRM}/research/c1/reject`)[0]?.body).toEqual({ note: 'Closed down' });
  });

  it('refuses a new candidate that is already a lead', async () => {
    const api = mockApi({
      [`GET ${M}/lead-research`]: { items: [], total: 0 },
      [`POST ${CRM}/duplicates`]: { duplicates: [{ id: 'l1', name: 'Blue Cafe', matched: 'phone', value: '9876543210' }], messages: ['Phone number 9876543210 already belongs to the lead "Blue Cafe".'] },
    });
    renderPage(<Research title="Lead research" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Add candidate' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Enter a name')).toBeInTheDocument();
    expect(within(dialog).getByText('Add at least one way to reach them: email, phone, website or social profile')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Blue Again');
    await userEvent.type(within(dialog).getByLabelText('Phone (optional)'), '9876543210');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('Phone number 9876543210 already belongs to the lead "Blue Cafe".')).toBeInTheDocument();
    expect(api.to(`POST ${M}/lead-research`)).toHaveLength(0);
  });
});

describe('Reminders', () => {
  const now = Date.parse('2026-12-12T10:00:00Z');
  it('colours a reminder by how soon it is due', () => {
    expect(urgency(record({ status: 'pending', dueAt: '2026-12-12T09:00:00Z' }), now).label).toBe('Overdue');
    expect(urgency(record({ status: 'pending', dueAt: '2026-12-13T09:00:00Z' }), now).label).toBe('Due soon');
    expect(urgency(record({ status: 'pending', dueAt: '2026-12-20T09:00:00Z' }), now).label).toBe('Upcoming');
    expect(urgency(record({ status: 'done', dueAt: '2026-12-01T09:00:00Z' }), now).label).toBe('Done');
  });

  it('marks a reminder done with its version', async () => {
    const r = record({ title: 'Call back', dueAt: '2026-12-20T09:00:00Z', status: 'pending', lead: 'l1' }, { id: 'r1', version: 2, refs: { lead: { id: 'l1', title: 'Blue Cafe', deleted: false } } });
    const api = mockApi({ [`GET ${M}/reminders`]: { items: [r], total: 1 }, [`PUT ${M}/reminders/r1`]: r });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    expect(await screen.findByRole('link', { name: 'Blue Cafe' })).toHaveAttribute('href', '/o/acme/pipeline?lead=l1');
    await userEvent.click(screen.getByRole('button', { name: 'Mark done' }));
    expect(api.to(`PUT ${M}/reminders/r1`)[0]?.body).toEqual({ values: { title: 'Call back', dueAt: '2026-12-20T09:00:00Z', status: 'done', lead: 'l1' }, version: 2 });
  });

  it('says so when nothing is due, and shows a failed load', async () => {
    mockApi({ [`GET ${M}/reminders`]: { items: [], total: 0 } });
    const { unmount } = renderPage(<Reminders title="Reminders" />, { session: member, definition });
    expect(await screen.findByText('No reminders here.')).toBeInTheDocument();
    unmount();
    mockApi({ [`GET ${M}/reminders`]: { status: 500, body: { error: 'Something went wrong on our side. Try again.' } } });
    renderPage(<Reminders title="Reminders" />, { session: member, definition });
    expect(await screen.findByText('Something went wrong on our side. Try again.')).toBeInTheDocument();
  });
});

describe('Broadcasts', () => {
  const draft = record({ name: 'December hello', channel: 'email', status: 'draft' }, { id: 'b1' });
  const routes = {
    [`GET ${M}/broadcasts`]: { items: [draft], total: 1 },
    [`GET ${M}/email-templates`]: { items: [], total: 0 },
    [`GET ${CRM}/settings/stages`]: { stages, revision: 1, counts: {}, canManage: false },
  };

  it('checks a new broadcast and saves it as a draft', async () => {
    const api = mockApi({ ...routes, [`POST ${M}/broadcasts`]: draft });
    renderPage(<Broadcasts title="Broadcasts" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'New broadcast' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save draft' }));
    expect(await within(dialog).findByText('Name the broadcast')).toBeInTheDocument();
    expect(within(dialog).getByText('Write a message first.')).toBeInTheDocument();
    expect(within(dialog).getByText('Add a subject for an email broadcast.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Hello');
    await userEvent.type(within(dialog).getByLabelText('Subject'), 'Hi {{{{first_name}}');
    await userEvent.type(within(dialog).getByLabelText('Message'), 'News from us');
    await pick('Lead type', 'Partner', dialog);
    await pick('Stage', 'Qualified', dialog);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save draft' }));
    await screen.findByRole('button', { name: 'New broadcast' });
    expect(api.to(`POST ${M}/broadcasts`)[0]?.body).toEqual({ values: {
      name: 'Hello', channel: 'email', template: null, subject: 'Hi {{first_name}}', message: 'News from us', audienceType: 'partner', audienceStage: 'qualified', status: 'draft',
    } });
  });

  it('previews who gets it, then queues it', async () => {
    const api = mockApi({
      ...routes,
      [`POST ${CRM}/broadcasts/b1/preview`]: { matched: 3, eligible: 1, skipped: { 'do-not-contact': 1, 'no-address': 1 }, samples: [{ to: 'asha@acme.com', subject: 'Hi Asha', body: 'News' }] },
      [`POST ${CRM}/broadcasts/b1/queue`]: { broadcast: draft, queued: 1, skipped: {} },
    });
    renderPage(<Broadcasts title="Broadcasts" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Preview' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('1 of 3 matching leads get this message.')).toBeInTheDocument();
    expect(within(dialog).getByText('Skipped — Do not contact: 1')).toBeInTheDocument();
    expect(within(dialog).getByText('Hi Asha')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Queue 1 messages' }));
    expect(await screen.findByText('Queued 1 messages.')).toBeInTheDocument();
    expect(api.to(`POST ${CRM}/broadcasts/b1/queue`)).toHaveLength(1);
  });

  it('shows the server refusing to queue', async () => {
    mockApi({
      ...routes,
      [`POST ${CRM}/broadcasts/b1/preview`]: { status: 422, body: { error: 'One broadcast takes up to 10000 leads. Narrow the filter.' } },
    });
    renderPage(<Broadcasts title="Broadcasts" />, { session: member, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Preview' }));
    expect(await screen.findByText('One broadcast takes up to 10000 leads. Narrow the filter.')).toBeInTheDocument();
  });
});
