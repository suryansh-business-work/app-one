import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { admin, M, page, R } from '../fixtures.ts';
import { Submissions } from './Submissions.tsx';

const demo = record({
  name: 'Kiran', email: 'kiran@globex.com', company: 'Globex', formType: 'demo', subject: 'Demo please', message: 'We have 40 people.', status: 'new',
  attachments: [{ id: 'f9', name: 'brief.pdf', mime: 'application/pdf', size: 5 }], pageUrl: 'https://acme.com/pricing',
}, { id: 's1', version: 2 });
const spam = record({ name: 'Bot', email: 'bot@spam.io', formType: 'contact', status: 'spam' }, { id: 's2' });
const open = (path = '/o/acme') => renderPage(<Submissions title="Contact submissions" />, { ...admin, path });

describe('Contact submissions', () => {
  it('lists what visitors sent', async () => {
    mockApi({ [`GET ${M('submissions')}`]: page([demo, spam]) });
    open();
    const rows = await screen.findAllByRole('row');
    expect(within(rows[1]!).getByText('Demo request')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Demo please')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Spam')).toBeInTheDocument();
  });

  it('filters by form', async () => {
    const api = mockApi({ [`GET ${M('submissions')}`]: page([]) });
    open();
    expect(await screen.findByText('No submissions yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Form' }));
    await userEvent.click(screen.getByRole('option', { name: 'Quote request' }));
    expect(await screen.findByText('Nothing matches these filters.')).toBeInTheDocument();
    expect(api.to(`GET ${M('submissions')}`).at(-1)!.query.get('f.formType')).toBe('quote');
  });

  it('opens a submission with attachments and resolves it', async () => {
    const api = mockApi({ [`GET ${M('submissions')}`]: page([demo]), [`PUT ${R('submissions', 's1')}`]: demo });
    open('/o/acme?submission=s1');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('We have 40 people.')).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'brief.pdf' })).toHaveAttribute('href', '/api/o/acme/files/f9');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Status' }));
    await userEvent.click(screen.getByRole('option', { name: 'Resolved' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save status' }));
    await vi.waitFor(() => expect(api.to(`PUT ${R('submissions', 's1')}`)).toHaveLength(1));
    expect(api.to(`PUT ${R('submissions', 's1')}`)[0]!.body).toMatchObject({ values: { status: 'resolved', email: 'kiran@globex.com' }, version: 2 });
  });

  it('keeps the dialog open with the error when saving fails', async () => {
    mockApi({ [`GET ${M('submissions')}`]: page([demo]), [`PUT ${R('submissions', 's1')}`]: { status: 409, body: { error: 'Someone else changed this' } } });
    open('/o/acme?submission=s1');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Status' }));
    await userEvent.click(screen.getByRole('option', { name: 'Archived' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save status' }));
    expect(await within(dialog).findByText('Someone else changed this')).toBeInTheDocument();
  });

  it('shows the error when the list cannot load', async () => {
    mockApi({ [`GET ${M('submissions')}`]: { status: 500, body: { error: 'Submissions are unavailable' } } });
    open();
    expect(await screen.findByText('Submissions are unavailable')).toBeInTheDocument();
  });
});
