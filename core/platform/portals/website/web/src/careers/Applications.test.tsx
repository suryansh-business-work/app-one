import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { admin, M, page, R } from '../fixtures.ts';
import { Applications } from './Applications.tsx';

vi.setConfig({ testTimeout: 30_000 });

const asha = record({
  name: 'Asha Rao', email: 'asha@mail.com', phone: '+919876543210', job: 'j1', role: 'Backend Engineer', status: 'new', resumeUrl: 'https://cv.example.com/asha.pdf', coverNote: 'Keen to join.',
}, { id: 'a1', version: 1, refs: { job: { id: 'j1', title: 'Backend Engineer', deleted: false } } });
const ravi = record({ name: 'Ravi', email: 'ravi@mail.com', role: 'Designer', status: 'hired', resume: { id: 'f1', name: 'ravi.pdf', mime: 'application/pdf', size: 10 } }, { id: 'a2' });
const open = (path = '/o/acme') => renderPage(<Applications title="Applications" />, { ...admin, path });

describe('Applications', () => {
  it('lists applications with role and status', async () => {
    mockApi({ [`GET ${M('applications')}`]: page([asha, ravi]) });
    open();
    const rows = await screen.findAllByRole('row');
    expect(within(rows[1]!).getByText('Asha Rao')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('New')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Hired')).toBeInTheDocument();
  });

  it('filters by status', async () => {
    const api = mockApi({ [`GET ${M('applications')}`]: page([]) });
    open();
    expect(await screen.findByText('No applications yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'Status' }));
    await userEvent.click(screen.getByRole('option', { name: 'Shortlisted' }));
    expect(await screen.findByText('No applications with this status.')).toBeInTheDocument();
    expect(api.to(`GET ${M('applications')}`).at(-1)!.query.get('f.status')).toBe('shortlisted');
  });

  it('opens one with its resume and moves it on', async () => {
    const api = mockApi({ [`GET ${M('applications')}`]: page([asha, ravi]), [`PUT ${R('applications', 'a1')}`]: asha });
    open();
    await userEvent.click(await screen.findByText('Asha Rao'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('link', { name: 'Open the resume' })).toHaveAttribute('href', 'https://cv.example.com/asha.pdf');
    expect(within(dialog).getByText('Keen to join.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Save status' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Status' }));
    await userEvent.click(screen.getByRole('option', { name: 'Shortlisted' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save status' }));
    await vi.waitFor(() => expect(api.to(`PUT ${R('applications', 'a1')}`)).toHaveLength(1));
    expect(api.to(`PUT ${R('applications', 'a1')}`)[0]!.body).toEqual({ values: { ...asha.values, status: 'shortlisted' }, version: 1 });
  });

  it('links an uploaded resume', async () => {
    mockApi({ [`GET ${M('applications')}`]: page([ravi]) });
    open('/o/acme?application=a2');
    expect(await screen.findByRole('link', { name: 'ravi.pdf' })).toHaveAttribute('href', '/api/o/acme/files/f1');
  });

  it('shows the error when the list cannot load', async () => {
    mockApi({ [`GET ${M('applications')}`]: { status: 500, body: { error: 'Applications are unavailable' } } });
    open();
    expect(await screen.findByText('Applications are unavailable')).toBeInTheDocument();
  });

  it('shows an unknown status as it is, and closes an application unchanged', async () => {
    const odd = record({ name: 'Lee', email: 'lee@mail.com', role: 'Designer', status: 'withdrawn' }, { id: 'a3' });
    mockApi({ [`GET ${M('applications')}`]: page([odd]) });
    open();
    const rows = await screen.findAllByRole('row');
    expect(within(rows[1]!).getByText('withdrawn')).toBeInTheDocument();
    await userEvent.click(within(rows[1]!).getByText('Lee'));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getAllByText('—')).toHaveLength(3);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('starts an application without a status as new', async () => {
    const fresh = record({ name: 'Mo', email: 'mo@mail.com', role: 'Designer' }, { id: 'a4' });
    mockApi({ [`GET ${M('applications')}`]: page([fresh]) });
    open('/o/acme?application=a4');
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('combobox', { name: 'Status' })).toHaveTextContent('New');
    expect(within(dialog).getByRole('button', { name: 'Save status' })).toBeEnabled();
  });
});
