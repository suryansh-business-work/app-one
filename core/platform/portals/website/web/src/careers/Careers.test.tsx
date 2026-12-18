import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, admin, job, settings } from '../fixtures.ts';
import { Careers } from './Careers.tsx';
import { expiryDate } from './JobEditor.tsx';

vi.setConfig({ testTimeout: 30_000 });

const JOBS = `GET ${API}/careers/jobs`;
const closed = record({ ...job.values, title: 'Designer', applicationsClosed: true }, { id: 'j2' });
const list = { rows: [{ job, status: 'open', imageUrl: 'https://acme.com/team.png', applications: 4, applicants: 3, newApplications: 2, hrEmail: 'hr@acme.com' }, { job: closed, status: 'closed', imageUrl: null, applications: 1, applicants: 1, newApplications: 0, hrEmail: 'hr@acme.com' }], settings, careersUrl: 'https://acme.com/careers' };
const stats = { views: 12, uniqueViews: 9, applications: 4, applicants: 3, byStatus: { new: 2, shortlisted: 2 }, days: [{ day: '2026-12-18', views: 5, applications: 1 }, { day: '2026-12-19', views: 7, applications: 3 }] };
const STATS = `GET ${API}/careers/jobs/j1/stats`;
const row = async (name: string) => (await screen.findByText(name)).closest('tr')!;
const open = (path = '/o/acme') => renderPage(<Careers title="Job posts" />, { ...admin, path });

describe('Job posts', () => {
  it('lists each post with its status, views and applications', async () => {
    mockApi({ [JOBS]: list });
    open();
    const first = await row('Backend Engineer');
    expect(within(first).getByText('Open')).toBeInTheDocument();
    expect(within(first).getByText('12 (9 unique)')).toBeInTheDocument();
    expect(within(first).getByText('4 · 2 new')).toBeInTheDocument();
    expect(within(first).getByText('Full-time · Hybrid')).toBeInTheDocument();
    expect(within(await row('Designer')).getByText('Closed')).toBeInTheDocument();
    for (const [label, value] of [['Open now', '1'], ['Views', '24'], ['All applications', '5'], ['Not looked at', '2']] as const) {
      expect(screen.getAllByText(label).some((x) => x.nextSibling?.textContent === value)).toBe(true);
    }
  });

  it('sorts by the HR contact and the number of applications', async () => {
    const [first, second] = list.rows;
    mockApi({ [JOBS]: { ...list, rows: [{ ...first, hrEmail: 'zoe@acme.com' }, { ...second, hrEmail: 'amy@acme.com' }] } });
    open();
    const sort = async (header: string) => userEvent.click(within(await screen.findByRole('columnheader', { name: new RegExp(header) })).getByText(header));
    const contacts = () => screen.getAllByText(/@acme\.com$/).map((x) => x.textContent);
    await sort('HR contact');
    await vi.waitFor(() => expect(contacts()).toEqual(['amy@acme.com', 'zoe@acme.com']));
    await sort('Applications');
    await vi.waitFor(() => expect(contacts()).toEqual(['zoe@acme.com', 'amy@acme.com']));
  });

  it('searches and filters the posts', async () => {
    mockApi({ [JOBS]: list });
    open();
    await row('Designer');
    const choose = async (box: string, option: string) => {
      await userEvent.click(screen.getByRole('combobox', { name: box }));
      await userEvent.click(screen.getByRole('option', { name: option }));
    };
    await choose('Status', 'Closed');
    await vi.waitFor(() => expect(screen.queryByText('Backend Engineer')).not.toBeInTheDocument());
    await choose('Status', 'Draft');
    expect(await screen.findByText('No job post matches.')).toBeInTheDocument();
    await choose('Status', 'All');
    await choose('Department', 'Tech');
    fireEvent.change(await screen.findByPlaceholderText('Search job posts'), { target: { value: 'backend' } });
    await vi.waitFor(() => expect(screen.queryByText('Designer')).not.toBeInTheDocument());
    expect(screen.getByText('Backend Engineer')).toBeInTheDocument();
  });

  it('opens a live post on the website and deletes one after asking', async () => {
    const go = vi.spyOn(window, 'open').mockReturnValue(null);
    const api = mockApi({ [JOBS]: list, [`DELETE ${API}/careers/jobs/j1`]: { ok: true }, [`DELETE ${API}/careers/jobs/j2`]: { status: 409, body: { error: 'Someone changed it' } } });
    open();
    const pick = async (name: string, action: string) => {
      await userEvent.click(await screen.findByRole('button', { name: `${name} actions` }));
      await userEvent.click(await screen.findByRole('menuitem', { name: action }));
      await vi.waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument(), { timeout: 5000 });
    };
    await pick('Backend Engineer', 'Open on the website');
    expect(go).toHaveBeenCalledWith('https://acme.com/careers/backend-engineer', '_blank', 'noopener');
    await userEvent.click(await screen.findByRole('button', { name: 'Designer actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Open on the website' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(await screen.findByText(/Its application stays in Applications/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Someone changed it')).toBeInTheDocument();
    await pick('Backend Engineer', 'Delete');
    expect(await screen.findByText(/Its 4 applications stay in Applications/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await vi.waitFor(() => expect(api.to(JOBS)).toHaveLength(2));
    expect(api.to(`DELETE ${API}/careers/jobs/j1`)[0]!.query.get('version')).toBe('3');
    go.mockRestore();
  });

  it('shows how a post is doing and keeps its picture', async () => {
    const api = mockApi({ [JOBS]: list, [STATS]: stats, [`PUT ${API}/careers/jobs/j1`]: { job } });
    open('/o/acme?job=j1');
    const bars = await screen.findByRole('list', { name: 'Views in the last 30 days' });
    expect(within(bars).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText('33% of unique views')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open applications' })).toHaveAttribute('href', '/o/acme/applications?job=j1');
    const picture = screen.getByLabelText('Picture');
    expect(picture).toHaveValue('https://acme.com/team.png');
    fireEvent.change(picture, { target: { value: 'team.png' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save job post' }));
    expect(screen.getByText('Use an http(s) link to a picture')).toBeInTheDocument();
    fireEvent.change(picture, { target: { value: '' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save job post' }));
    await vi.waitFor(() => expect(api.to(`PUT ${API}/careers/jobs/j1`)).toHaveLength(1));
    expect((api.to(`PUT ${API}/careers/jobs/j1`)[0]!.body as { imageUrl: string }).imageUrl).toBe('');
  });

  it('shows a post nobody opened yet', async () => {
    mockApi({ [JOBS]: list, [STATS]: { ...stats, views: 0, uniqueViews: 0, byStatus: { hired: 1 } } });
    open('/o/acme?job=j1');
    expect(await screen.findByText('0 unique')).toBeInTheDocument();
    expect(screen.queryByText(/of unique views/)).not.toBeInTheDocument();
  });

  it('says when there are no posts', async () => {
    mockApi({ [JOBS]: { rows: [], settings, careersUrl: null } });
    open();
    expect(await screen.findByText(/No job posts yet/)).toBeInTheDocument();
  });

  it('shows the error when the list cannot load', async () => {
    mockApi({ [JOBS]: { status: 500, body: { error: 'Careers are unavailable' } } });
    open();
    expect(await screen.findByText('Careers are unavailable')).toBeInTheDocument();
  });

  it('checks a new post before sending it', async () => {
    const api = mockApi({ [JOBS]: { rows: [], settings, careersUrl: null } });
    open('/o/acme?job=new');
    await userEvent.click(await screen.findByRole('button', { name: 'Save job post' }));
    expect(screen.getByText('Job title is required')).toBeInTheDocument();
    expect(screen.getByText('Description is required')).toBeInTheDocument();
    expect(screen.getByText('Check the highlighted fields.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/careers/jobs`)).toHaveLength(0);
  });

  it('creates a post with its values and the default closing date', async () => {
    const api = mockApi({ [JOBS]: { rows: [], settings, careersUrl: null }, [`POST ${API}/careers/jobs`]: { status: 201, body: { job } } });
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
  }, 30_000);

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

  it('fills gaps in a row and opens a post from it, then closes it', async () => {
    const bare = record({ title: 'Writer', department: 'Content', location: 'Remote', employmentType: 'gig', workMode: 'hybrid' }, { id: 'j3' });
    const api = mockApi({ [JOBS]: { rows: [{ job: bare, status: 'draft', imageUrl: null, applications: 1, applicants: 1, newApplications: 0, hrEmail: '' }], settings, careersUrl: null } });
    open();
    const only = await row('Writer');
    for (const text of ['gig · Hybrid', 'Draft', '0', '1', '—']) expect(within(only).getByText(text)).toBeInTheDocument();
    expect(screen.getByText('Of 1 post')).toBeInTheDocument();
    await userEvent.click(within(only).getByRole('button', { name: 'Writer actions' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(await screen.findByDisplayValue('Writer')).toBeInTheDocument();
    expect(screen.getByText('Lives at /careers/writer')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('button', { name: 'New job post' })).toBeInTheDocument();
    // A click on the row opens it as well.
    await userEvent.click(await screen.findByText('gig · Hybrid'));
    expect(await screen.findByDisplayValue('Writer')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.to(JOBS)).toHaveLength(1);
  });

  it('keeps a post when the question is answered with no', async () => {
    const writer = record({ title: 'Writer', department: 'Content' }, { id: 'j3' });
    const api = mockApi({ [JOBS]: { ...list, rows: [...list.rows, { job: writer, status: 'draft', imageUrl: null, applications: 0, applicants: 0, newApplications: 0, hrEmail: '' }] } });
    open();
    await userEvent.click(screen.queryByRole('combobox', { name: 'Department' }) ?? await screen.findByRole('combobox', { name: 'Department' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Every department', 'Content', 'Tech']);
    await userEvent.click(screen.getByRole('option', { name: 'Content' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Writer actions' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    expect(await screen.findByText('The job page stops working.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('opens the empty form from the list', async () => {
    mockApi({ [JOBS]: { rows: [], settings, careersUrl: null } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'New job post' }));
    expect(await screen.findByRole('button', { name: 'Save job post' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Apply by/)).toHaveValue(expiryDate(30));
    expect(screen.getByText('Leave empty to use hr@acme.com')).toBeInTheDocument();
  });

  it('says when the post asked for is gone', async () => {
    mockApi({ [JOBS]: list });
    open('/o/acme?job=j9');
    expect(await screen.findByText('This job post no longer exists.')).toBeInTheDocument();
  });

  it('leaves the closing date and HR email empty when the settings have none', async () => {
    mockApi({ [JOBS]: { rows: [], careersUrl: null, settings: { ...settings, defaultExpiryDays: 0, hrEmail: '' } } });
    open('/o/acme?job=new');
    expect(await screen.findByLabelText(/Apply by/)).toHaveValue('');
    expect(screen.queryByText(/Leave empty to close/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Leave empty to use/)).not.toBeInTheDocument();
  });

  it('shows a save that never reached the server, and names an untitled post', async () => {
    mockApi({ [JOBS]: list, [`PUT ${API}/careers/jobs/j1`]: () => { throw new TypeError('Network is down'); } });
    open('/o/acme?job=j1');
    expect(await screen.findByRole('heading', { name: 'Edit Backend Engineer' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save job post' }));
    expect(await screen.findByText('Network is down')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Job title/), { target: { value: '' } });
    expect(screen.getByRole('heading', { name: 'Edit job post' })).toBeInTheDocument();
  });
});
