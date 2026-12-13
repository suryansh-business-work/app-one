import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, admin, job, settings } from '../fixtures.ts';
import { Careers } from './Careers.tsx';
import { expiryDate } from './JobEditor.tsx';

const JOBS = `GET ${API}/careers/jobs`;
const closed = record({ ...job.values, title: 'Designer', applicationsClosed: true }, { id: 'j2' });
const list = { rows: [{ job, status: 'open', applications: 4, applicants: 3, newApplications: 2, hrEmail: 'hr@acme.com' }, { job: closed, status: 'closed', applications: 0, applicants: 0, newApplications: 0, hrEmail: 'hr@acme.com' }], settings };
const open = (path = '/o/acme') => renderPage(<Careers title="Job posts" />, { ...admin, path });

describe('Job posts', () => {
  it('lists each post with its status, views and applications', async () => {
    mockApi({ [JOBS]: list });
    open();
    const rows = await screen.findAllByRole('row');
    expect(within(rows[1]!).getByText('Backend Engineer')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Open')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('12 (9 unique)')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('4 · 2 new')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Full-time · Hybrid')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Closed')).toBeInTheDocument();
  });

  it('says when there are no posts', async () => {
    mockApi({ [JOBS]: { rows: [], settings } });
    open();
    expect(await screen.findByText(/No job posts yet/)).toBeInTheDocument();
  });

  it('shows the error when the list cannot load', async () => {
    mockApi({ [JOBS]: { status: 500, body: { error: 'Careers are unavailable' } } });
    open();
    expect(await screen.findByText('Careers are unavailable')).toBeInTheDocument();
  });

  it('checks a new post before sending it', async () => {
    const api = mockApi({ [JOBS]: { rows: [], settings } });
    open('/o/acme?job=new');
    await userEvent.click(await screen.findByRole('button', { name: 'Save job post' }));
    expect(screen.getByText('Job title is required')).toBeInTheDocument();
    expect(screen.getByText('Description is required')).toBeInTheDocument();
    expect(screen.getByText('Check the highlighted fields.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/careers/jobs`)).toHaveLength(0);
  });

  it('creates a post with its values and the default closing date', async () => {
    const api = mockApi({ [JOBS]: { rows: [], settings }, [`POST ${API}/careers/jobs`]: { status: 201, body: { job } } });
    open('/o/acme?job=new');
    await userEvent.type(await screen.findByLabelText(/Job title/), 'Backend Engineer');
    await userEvent.type(screen.getByLabelText(/Department/), 'Tech');
    await userEvent.type(screen.getByLabelText(/^Location/), 'Pune');
    await userEvent.type(screen.getByLabelText(/^Summary/), 'Build the platform.');
    await userEvent.type(screen.getByLabelText(/^Description/), 'Rust and Mongo.');
    await userEvent.type(screen.getByLabelText('Requirements'), 'Rust{enter}SQL');
    await userEvent.click(screen.getByRole('button', { name: 'Save job post' }));
    await vi.waitFor(() => expect(api.to(`POST ${API}/careers/jobs`)).toHaveLength(1));
    const body = api.to(`POST ${API}/careers/jobs`)[0]!.body as { values: Record<string, unknown> };
    expect(body.values).toMatchObject({
      title: 'Backend Engineer', department: 'Tech', location: 'Pune', employmentType: 'full-time', workMode: 'on-site', requirements: 'Rust\nSQL',
      salaryCurrency: 'INR', published: true, applyBy: `${expiryDate(30)}T23:59:59Z`, slug: null,
    });
    expect(await screen.findByRole('button', { name: 'New job post' })).toBeInTheDocument();
  });

  it('saves an edited post with its version and shows the server’s field errors', async () => {
    const api = mockApi({
      [JOBS]: list,
      [`PUT ${API}/careers/jobs/j1`]: { status: 422, body: { error: 'Check the fields', fields: { slug: 'Choose a different web address (slug) for this job' } } },
    });
    open('/o/acme?job=j1');
    expect(await screen.findByDisplayValue('Backend Engineer')).toBeInTheDocument();
    expect(screen.getByLabelText('Responsibilities')).toHaveValue('Ship\nReview');
    await userEvent.click(screen.getByRole('button', { name: 'Save job post' }));
    await vi.waitFor(() => expect(api.to(`PUT ${API}/careers/jobs/j1`)).toHaveLength(1));
    expect((api.to(`PUT ${API}/careers/jobs/j1`)[0]!.body as { version: number }).version).toBe(3);
    expect(await screen.findByText('Choose a different web address (slug) for this job')).toBeInTheDocument();
  });

  it('says when someone else changed the post', async () => {
    mockApi({ [JOBS]: list, [`PUT ${API}/careers/jobs/j1`]: { status: 409, body: { error: 'Conflict' } } });
    open('/o/acme?job=j1');
    await userEvent.click(await screen.findByRole('button', { name: 'Save job post' }));
    expect(await screen.findByText('Someone else changed this job post. Reload to see their changes.')).toBeInTheDocument();
  });
});
