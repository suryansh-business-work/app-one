import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Broadcasts } from './Broadcasts.tsx';
import { CRM, definition, M, member, pick, stages } from './fixtures.ts';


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
