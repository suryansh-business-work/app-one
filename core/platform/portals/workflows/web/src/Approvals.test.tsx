import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Approvals } from './Approvals.tsx';
import { admin, API, fill, question } from './fixtures.ts';

const LIST = `GET ${API}/flow-approvals`;
const ANSWER = `POST ${API}/flow-approvals/q1`;
const show = () => renderPage(<Approvals title="Approvals" />, { session: admin });

describe('approvals', () => {
  it('are answered with a comment, and leave the list', async () => {
    const api = mockApi({ [LIST]: { items: [question('q1')] }, [ANSWER]: question('q1', { status: 'answered' }) });
    show();
    const card = within(await screen.findByRole('group', { name: 'Give 20% off?' }));
    expect(card.getByText(/Asks you/)).toBeInTheDocument();
    expect(card.getByText('Order 12')).toBeInTheDocument();
    expect(card.getByRole('link', { name: 'Lead triage' })).toHaveAttribute('href', '/o/acme/runs/r1');
    fill('Comment (optional)', 'A good customer');
    api.set(LIST, { items: [] });
    await userEvent.click(card.getByRole('button', { name: 'Approve' }));
    expect(await screen.findByText('Nothing waits for an answer.')).toBeInTheDocument();
    expect(api.to(ANSWER)[0].body).toEqual({ choice: 'approved', comment: 'A good customer' });
    expect(screen.getByText('Answered: the run goes on')).toBeInTheDocument();
  });

  it('stay when the answer came too late', async () => {
    mockApi({ [LIST]: { items: [question('q1', { kind: 'odd', message: '' })] }, [ANSWER]: { status: 409, body: { error: 'Already answered.' } } });
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    expect(await screen.findByText('Already answered.')).toBeInTheDocument();
    expect(screen.getByText(/^odd/)).toBeInTheDocument();
  });

  it('say who can answer when you cannot', async () => {
    mockApi({ [LIST]: { items: [question('q1', { mayAnswer: false }), question('q2', { mayAnswer: false, approvers: [] })] } });
    show();
    expect(await screen.findByText('Waiting for dev@acme.com.')).toBeInTheDocument();
    expect(screen.getByText('Waiting for an owner or admin.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
  });

  it('that are closed show the answer', async () => {
    const closed = { status: 'answered', by: 'dev@acme.com', answeredAt: '2026-12-02T11:00:00Z', mayAnswer: false };
    const api = mockApi({ [LIST]: { items: [] } });
    show();
    await screen.findByText('Nothing waits for an answer.');
    api.set(LIST, { items: [
      question('q1', { ...closed, choice: 'approved', comment: 'Fine' }), question('q2', { ...closed, choice: 'gone' }), question('q3', { status: 'expired', mayAnswer: false }),
    ] });
    await userEvent.click(screen.getByRole('button', { name: 'Closed' }));
    expect(await screen.findByText('dev@acme.com: Approve · Fine')).toBeInTheDocument();
    expect(screen.getByText('dev@acme.com: gone')).toBeInTheDocument();
    expect(screen.getByText('Time is up')).toBeInTheDocument();
    expect(api.calls.at(-1)!.query.get('status')).toBe('closed');
    api.set(LIST, { items: [] });
    await userEvent.click(screen.getByRole('button', { name: 'Closed' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await userEvent.click(screen.getByRole('button', { name: 'Closed' }));
    expect(await screen.findByText('No closed questions yet.')).toBeInTheDocument();
  });

  it('say when they cannot be read', async () => {
    const api = mockApi({ [LIST]: { status: 500, body: { error: 'Broken' } } });
    show();
    expect(await screen.findByText('Broken')).toBeInTheDocument();
    api.set(LIST, { items: [question('q1')] });
    await userEvent.click(screen.getByRole('button', { name: /again|retry/i }));
    await waitFor(() => expect(screen.getByText('Order 12')).toBeInTheDocument());
  });
});
