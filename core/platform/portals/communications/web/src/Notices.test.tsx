import { mockApi, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { NoticeRule } from './deskApi.ts';
import { API, definition, member } from './fixtures.ts';
import { Notices } from './Notices.tsx';

const admin = sessionAs('communications', 'admin');
const PATH = `${API}/notices`;
const rule = (kind: string, label: string, more: Partial<NoticeRule> = {}): NoticeRule => ({
  kind, group: 'Employees', label, about: `About ${label}`, enabled: true, version: 0, updatedBy: null, updatedAt: null, template: 'employee_notice', templateId: null, templateActive: false, ...more,
});
const items = [
  rule('employee-notice', 'A notice for an employee'),
  rule('approval', 'An approval was decided', { group: 'Owners and admins', enabled: false, version: 3, updatedAt: '2026-12-10T10:00:00Z', updatedBy: 'asha@acme.com', template: 'approval_decided', templateId: 't9' }),
  rule('alert', 'A connection needs attention', { group: 'Owners and admins', updatedAt: '2026-12-10T10:00:00Z', template: 'connection_alert', templateId: 't1' }),
];
const open = (session = admin) => renderPage(<Notices title="Notices by email" />, { definition, session });
const toggle = (label: string) => screen.findByRole('switch', { name: `Email: ${label}` });

describe('Notices by email', () => {
  it('shows everyone what goes out, but only admins may change it', async () => {
    mockApi({ [`GET ${PATH}`]: { items } });
    open(member);
    expect(await toggle('A notice for an employee')).toBeDisabled();
    expect(screen.getByText('Only owners and admins of the organization can change these.')).toBeInTheDocument();
    const managers = within(screen.getByRole('list', { name: 'Owners and admins' }));
    expect(managers.getAllByRole('listitem')).toHaveLength(2);
    expect(managers.getByText(/^Changed .* by asha@acme.com$/)).toBeInTheDocument();
    expect(managers.getByText('Your template connection_alert is switched off, so nothing goes out.')).toBeInTheDocument();
    expect(await toggle('An approval was decided')).not.toBeChecked();
  });

  it('switches a kind on and off, and says when someone was faster', async () => {
    const after = [{ ...items[0]!, enabled: false, version: 1 }, { ...items[1]!, enabled: true, version: 4 }, items[2]!];
    const api = mockApi({ [`GET ${PATH}`]: { items }, [`PUT ${PATH}/employee-notice`]: { items: after }, [`PUT ${PATH}/approval`]: { items: after }, [`PUT ${PATH}/alert`]: { status: 409, body: { error: 'Someone changed this first.' } } });
    open();
    await userEvent.click(await toggle('A notice for an employee'));
    expect(await screen.findByText('"A notice for an employee" is not emailed any more.')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}/employee-notice`)[0]!.body).toEqual({ version: 0, enabled: false });
    expect(await toggle('A notice for an employee')).not.toBeChecked();
    await userEvent.click(await toggle('A connection needs attention'));
    expect(await screen.findByText('Someone changed this first.')).toBeInTheDocument();
    expect(await toggle('A connection needs attention')).toBeChecked();
  });

  it('switches one on', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { items }, [`PUT ${PATH}/approval`]: { items } });
    open();
    await userEvent.click(await toggle('An approval was decided'));
    expect(await screen.findByText('"An approval was decided" is emailed from now on.')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}/approval`)[0]!.body).toEqual({ version: 3, enabled: true });
  });

  it('shows what an email looks like, ready-made or with the own template', async () => {
    const look = { kind: 'employee-notice', label: 'A notice for an employee', template: 'employee_notice', own: false, subject: 'New notice: Office closed', html: '<p>Hello</p>', stopped: null };
    const api = mockApi({ [`GET ${PATH}`]: { items }, [`GET ${PATH}/employee-notice/preview`]: look });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Preview: A notice for an employee' }));
    const panel = within(await screen.findByRole('dialog'));
    expect(await panel.findByText('Subject: New notice: Office closed')).toBeInTheDocument();
    expect(panel.getByText(/^The ready-made text/)).toBeInTheDocument();
    expect(panel.getByTitle('Email preview').getAttribute('srcdoc')).toContain('<p>Hello</p>');
    await userEvent.click(panel.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    api.set(`GET ${PATH}/alert/preview`, { ...look, own: true, template: 'connection_alert', stopped: 'Your template is switched off.' });
    await userEvent.click(screen.getByRole('button', { name: 'Preview: A connection needs attention' }));
    const second = within(await screen.findByRole('dialog'));
    expect(await second.findByText('Your template is switched off.')).toBeInTheDocument();
    expect(second.getByText('Your template connection_alert.')).toBeInTheDocument();
  });

  it('says when the list or a preview does not load', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { status: 500, body: { error: 'The database is not answering.' } } });
    open();
    expect(await screen.findByText('The database is not answering.')).toBeInTheDocument();
    api.set(`GET ${PATH}`, { items });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Preview: An approval was decided' }));
    expect(await within(await screen.findByRole('dialog')).findByRole('alert')).toBeInTheDocument();
  });
});
