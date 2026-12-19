import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PublicApp, visitOf } from './PublicApp.tsx';
import { PublicCentre, type CentrePage } from './PublicCentre.tsx';

const AT = '/api/public/legal/acme';
const centre = {
  org: { name: 'Acme Corp', logo: `${AT}/logo` },
  policies: [
    { slug: 'privacy-policy', title: 'Privacy Policy', category: 'Privacy', effectiveDate: '2026-04-01', updatedAt: '2026-11-02T10:00:00Z' },
    { slug: 'terms', title: 'Terms', category: null, effectiveDate: null, updatedAt: '2026-11-02T10:00:00Z' },
  ],
  officer: { name: 'Nisha Rao', email: 'officer@acme.com', phone: '+91 98765 43210', address: null },
  forms: { grievance: true, appeal: true, request: true, report: true },
  requestKinds: [{ value: 'review', label: 'Review a contract' }, { value: 'other', label: 'Something else' }],
  reporting: {
    contentKinds: [{ value: 'post', label: 'Post' }, { value: 'photo', label: 'Photo or video' }],
    reasons: [{ value: 'spam', label: 'Spam', needsDetails: false }, { value: 'other', label: 'Something else', needsDetails: true }],
  },
};
const open = (page: Omit<CentrePage, 'org'> = {}) => renderPage(<PublicCentre page={{ org: 'acme', ...page }} />);

describe('The public address', () => {
  it('names an emailed link or a legal page, and leaves the rest to the portal', () => {
    expect(visitOf('/s/abc_DEF-1')).toEqual({ token: 'abc_DEF-1' });
    expect(visitOf('/p/acme/')).toEqual({ org: 'acme' });
    expect(visitOf('/p/acme/policies')).toEqual({ org: 'acme' });
    expect(visitOf('/p/acme/policies/privacy%20policy')).toEqual({ org: 'acme', policy: 'privacy policy' });
    expect(visitOf('/p/acme/grievance')).toEqual({ org: 'acme', form: 'grievance' });
    expect(visitOf('/p/acme/report')).toEqual({ org: 'acme', form: 'report' });
    for (const other of ['/', '/o/acme', '/s', '/s/a.b', '/s/abc/more', '/p/acme/other', '/p/acme/appeal/x', '/p/acme/policies/a/b']) expect(visitOf(other)).toBeNull();
    expect(visitOf('/p/%E0%A4%A')).toEqual({ org: '%E0%A4%A' });
  });

  it('opens the page it names', async () => {
    mockApi({ [`GET ${AT}`]: centre, 'GET /api/t/tok': { status: 410, body: {} } });
    const { unmount } = render(<PublicApp visit={{ org: 'acme' }} />);
    expect(await screen.findByRole('heading', { name: 'Legal' })).toBeInTheDocument();
    unmount();
    render(<PublicApp visit={{ token: 'tok' }} />);
    expect(await screen.findByText('This link no longer works. Ask whoever sent it for a new one.')).toBeInTheDocument();
  });
});

describe('The legal pages of an organization', () => {
  it('lists policies, the grievance officer and the open forms', async () => {
    mockApi({ [`GET ${AT}`]: centre });
    open();
    expect(screen.getByLabelText('Loading')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/p/acme/policies/privacy-policy');
    expect(screen.getByText(/Privacy · in force from/)).toBeInTheDocument();
    expect(screen.getByText(/^updated /)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'officer@acme.com' })).toHaveAttribute('href', 'mailto:officer@acme.com');
    expect(screen.getByRole('link', { name: '+91 98765 43210' })).toHaveAttribute('href', 'tel:+919876543210');
    expect(screen.getByRole('link', { name: 'Appeal a decision' })).toHaveAttribute('href', '/p/acme/appeal');
    expect(screen.getByRole('link', { name: 'Acme Corp' })).toHaveAttribute('href', '/p/acme');
  });

  it('says when nothing is published, and when the page is closed', async () => {
    const api = mockApi({ [`GET ${AT}`]: { ...centre, policies: [], officer: null, forms: { grievance: false, appeal: false, request: false, report: false } } });
    const { unmount } = open();
    expect(await screen.findByText('Nothing is published here yet.')).toBeInTheDocument();
    unmount();
    api.set(`GET ${AT}`, { status: 404, body: { error: 'This page is not available' } });
    open();
    expect(await screen.findByText('This page is not available.')).toBeInTheDocument();
  });

  it('shows one policy to read, print and download', async () => {
    const p = { slug: 'privacy-policy', title: 'Privacy Policy', revision: '3', effectiveDate: '2026-04-01', content: 'We keep little.', updatedAt: '2026-11-02T10:00:00Z' };
    const api = mockApi({ [`GET ${AT}`]: centre, [`GET ${AT}/policies/privacy-policy`]: p });
    const first = open({ policy: 'privacy-policy' });
    expect(await screen.findByText('We keep little.')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download PDF' })).toHaveAttribute('href', `${AT}/policies/privacy-policy/pdf`);
    expect(screen.getByRole('link', { name: 'All policies' })).toHaveAttribute('href', '/p/acme');
    first.unmount();
    api.set(`GET ${AT}/policies/privacy-policy`, { ...p, revision: null, effectiveDate: null, content: '' });
    const second = open({ policy: 'privacy-policy' });
    expect(await screen.findByText('Last updated')).toBeInTheDocument();
    expect(screen.queryByText('Version')).not.toBeInTheDocument();
    second.unmount();
    open({ policy: 'gone' });
    expect(await screen.findByText('This page is not available.')).toBeInTheDocument();
  });

  it('takes a grievance and gives its number', async () => {
    const api = mockApi({ [`GET ${AT}`]: centre, [`POST ${AT}/forms/grievance`]: { reference: 'GRV-000009' } });
    const { container } = open({ form: 'grievance' });
    await userEvent.click(await screen.findByRole('button', { name: 'Send grievance' }));
    expect(await screen.findByText('Phone is required')).toBeInTheDocument();
    for (const [label, value] of [['Your name', 'Ravi'], ['Email', 'ravi@x.com'], ['Phone', '9876543210'], ['Subject', 'Refund'], ['What happened?', 'No refund yet']] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    await userEvent.click(screen.getByRole('button', { name: 'Send grievance' }));
    expect(await screen.findByText('GRV-000009')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/p/acme');
    expect(api.to(`POST ${AT}/forms/grievance`)[0]?.body).toEqual({
      name: 'Ravi', email: 'ravi@x.com', phone: '9876543210', address: '', supportTicketRef: '', subject: 'Refund', description: 'No refund yet', website: '',
    });
    expect(container.querySelector('input[name=website]')).toBeNull();
  });

  it('takes an appeal with a reason, and says what went wrong otherwise', async () => {
    const api = mockApi({ [`GET ${AT}`]: centre, [`POST ${AT}/forms/appeal`]: { status: 409, body: { error: 'You already appealed this' } } });
    open({ form: 'appeal' });
    await userEvent.click(await screen.findByRole('combobox', { name: 'Reason' }));
    await userEvent.click(await screen.findByRole('option', { name: 'This is a mistake' }));
    for (const [label, value] of [['Email', 'ravi@x.com'], ['What are you appealing?', 'A penalty'], ['Why should it change?', 'It was not me']] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    await userEvent.click(screen.getByRole('button', { name: 'Send appeal' }));
    expect(await screen.findByText('You already appealed this')).toBeInTheDocument();
    api.set(`POST ${AT}/forms/appeal`, () => { throw new Error('You are offline'); });
    await userEvent.click(screen.getByRole('button', { name: 'Send appeal' }));
    expect(await screen.findByText('You are offline')).toBeInTheDocument();
    expect(api.to(`POST ${AT}/forms/appeal`)[0]?.body).toMatchObject({ action: 'deduction', reason: 'incorrect', actionDate: '' });
  });

  it('thanks a robot that fills in the hidden field, and offers the organization’s kinds of request', async () => {
    const api = mockApi({ [`GET ${AT}`]: centre, [`POST ${AT}/forms/request`]: { reference: '' } });
    const { container } = open({ form: 'request' });
    expect(await screen.findByRole('combobox', { name: 'What is it about?' })).toHaveTextContent('Review a contract');
    fireEvent.change(container.querySelector('input[name=website]')!, { target: { value: 'http://spam' } });
    for (const [label, value] of [['Your name', 'Robot'], ['Email', 'bot@x.com'], ['What do you need?', 'Links'], ['Details', 'Buy now']] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(await screen.findByText(/We have it\./)).toBeInTheDocument();
    expect(screen.queryByText(/Your reference is/)).not.toBeInTheDocument();
    expect(api.to(`POST ${AT}/forms/request`)[0]?.body).toMatchObject({ kind: 'review', website: 'http://spam' });
  });

  it('takes a report of content, with or without an address to answer', async () => {
    const api = mockApi({ [`GET ${AT}`]: centre, [`POST ${AT}/forms/report`]: { reference: 'RPT-000004' } });
    const first = open({ form: 'report' });
    fireEvent.change(await screen.findByLabelText('Address of the content'), { target: { value: 'https://acme.com/p/1' } });
    await userEvent.click(screen.getByRole('combobox', { name: 'What is it?' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Photo or video' }));
    expect(screen.getByRole('combobox', { name: 'What is wrong with it?' })).toHaveTextContent('Spam');
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText('RPT-000004')).toBeInTheDocument();
    expect(screen.queryByText(/on its way to your email/)).not.toBeInTheDocument();
    expect(api.to(`POST ${AT}/forms/report`)[0]?.body).toEqual({
      contentUrl: 'https://acme.com/p/1', contentKind: 'photo', reason: 'spam', details: '', reporterName: '', reporterEmail: '', website: '',
    });
    first.unmount();
    open({ form: 'report' });
    fireEvent.change(await screen.findByLabelText('Email (optional)'), { target: { value: 'ravi@x.com' } });
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText('Say which content it is about')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Address of the content'), { target: { value: 'https://acme.com/p/2' } });
    await userEvent.click(screen.getByRole('button', { name: 'Send report' }));
    expect(await screen.findByText(/on its way to your email/)).toBeInTheDocument();
  });

  it('keeps a closed form closed, and opens one without any kinds', async () => {
    const api = mockApi({ [`GET ${AT}`]: { ...centre, forms: { ...centre.forms, appeal: false }, requestKinds: [] } });
    const { unmount } = open({ form: 'appeal' });
    expect(await screen.findByText('This page is not available.')).toBeInTheDocument();
    unmount();
    open({ form: 'request' });
    expect(await screen.findByRole('button', { name: 'Send request' })).toBeInTheDocument();
    expect(api.calls.length).toBeGreaterThan(1);
  });
});
