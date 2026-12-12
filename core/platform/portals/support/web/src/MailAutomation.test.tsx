import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { agent, API, M, owner, page } from './fixtures.ts';
import { MailAutomation } from './MailAutomation.tsx';

const mailbox = record(
  { mailbox: 'help@acme.com', active: true, ticketType: 'support', slaMinHours: 24, slaMaxHours: 48, replyTemplate: 'Hi {{sender_name}}, we logged {{ticket_no}}.' },
  { id: 'mb1', version: 3 },
);

describe('Mail automation', () => {
  it('shows members the mailboxes without changing them', async () => {
    mockApi({ [`GET ${M('mailboxes')}`]: page([mailbox]) });
    renderPage(<MailAutomation title="Mail automation" />, { session: agent });
    expect(await screen.findByText('help@acme.com')).toBeInTheDocument();
    expect(screen.getByText('24–48 hours')).toBeInTheDocument();
    expect(screen.getByText('Only owners and admins change mail automation.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change rule' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add mailbox' })).not.toBeInTheDocument();
  });

  it('adds a mailbox', async () => {
    const api = mockApi({ [`GET ${M('mailboxes')}`]: page([]), [`POST ${M('mailboxes')}`]: mailbox });
    renderPage(<MailAutomation title="Mail automation" />, { session: owner });
    expect(await screen.findByText('No support mailboxes yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Add mailbox' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Mailbox address'), 'help');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    expect(await within(dialog).findByText('Enter a valid email')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Mailbox address'), '@acme.com');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
    await screen.findByRole('button', { name: 'Add mailbox' });
    expect(api.to(`POST ${M('mailboxes')}`)[0]?.body).toEqual({ values: { mailbox: 'help@acme.com', displayName: null } });
  });

  it('walks the rule: the reference is required, the preview renders, the times are checked', async () => {
    const api = mockApi({
      [`GET ${M('mailboxes')}`]: page([mailbox]),
      [`POST ${API}/mail/preview`]: { text: 'Hi Asha, we logged ST-PREVIEW.', byAi: false },
      [`PUT ${API}/mailboxes/mb1/rule`]: { mailbox },
    });
    renderPage(<MailAutomation title="Mail automation" />, { session: owner });
    await userEvent.click(await screen.findByRole('button', { name: 'Change rule' }));
    await userEvent.click(screen.getByLabelText('Answer new emails automatically'));
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    const reply = screen.getByLabelText('Reply message');
    await userEvent.clear(reply);
    await userEvent.type(reply, 'Thanks for writing in.');
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('The reply message must include {{ticket_no}} — it is the reference the sender quotes back.')).toBeInTheDocument();
    await userEvent.type(reply, ' Reference: {{{{ticket_no}}');
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByText('Hi Asha, we logged ST-PREVIEW.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    const longest = screen.getByLabelText('Longest (hours)');
    await userEvent.clear(longest);
    await userEvent.type(longest, '12');
    await userEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    expect(await screen.findByText('The longest time cannot be shorter than the shortest')).toBeInTheDocument();
    await userEvent.clear(longest);
    await userEvent.type(longest, '72');
    await userEvent.click(screen.getByRole('button', { name: 'Save rule' }));
    await screen.findByRole('button', { name: 'Change rule' });
    expect(api.to(`PUT ${API}/mailboxes/mb1/rule`)[0]?.body).toEqual({
      replyTemplate: 'Thanks for writing in. Reference: {{ticket_no}}', aiEnabled: false, ticketType: 'support', active: false, slaMinHours: 24, slaMaxHours: 72, version: 3,
    });
  });
});
