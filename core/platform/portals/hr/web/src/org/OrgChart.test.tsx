import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { M, admin, asha, member, page } from '../fixtures.ts';
import { OrgChart } from './OrgChart.tsx';

const team = record({ name: 'Sales team', description: 'Who sells', active: true }, { id: 't1' });
const head = record({ title: 'Head of sales', structure: 't1', kind: 'head', person: 'e1', status: 'filled', monthlyCost: 200000, sortOrder: 1 }, { id: 's1', version: 3 });
const rep = record({ title: 'Account executive', structure: 't1', parent: 's1', kind: 'role', status: 'vacant', monthlyCost: 60000 }, { id: 's2', version: 2 });

const routes = (seats = [head, rep]) => ({
  [`GET ${M('team-structures')}`]: page([team]),
  [`GET ${M('team-seats')}`]: page(seats),
  [`GET ${M('employees')}`]: page([asha]),
});
const open = () => renderPage(<OrgChart title="Org chart" />, admin);

describe('Org chart', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the seats of the current structure, who sits in them and the cost', async () => {
    const api = mockApi(routes());
    open();
    expect(await screen.findByText('Head of sales')).toBeInTheDocument();
    expect(screen.getByText('Account executive')).toBeInTheDocument();
    expect(await screen.findByText('Head · Asha Rao')).toBeInTheDocument();
    expect(screen.getByText('Role · Open seat')).toBeInTheDocument();
    const cost = screen.getByLabelText('Team cost');
    expect(within(cost).getByText('Open seats').nextSibling).toHaveTextContent('1');
    // Amounts follow the viewer's locale (2,00,000 or 200,000), so only the digits are compared.
    expect(within(cost).getByText('Monthly cost of filled seats').nextSibling?.textContent?.replace(/[^\d]/g, '')).toMatch(/^200000(00)?$/);
    expect(api.to(`GET ${M('team-seats')}`)[0]!.query.get('f.structure')).toBe('t1');
  });

  it('adds a seat under another with exactly the form’s values', async () => {
    const created = record({ title: 'SDR', structure: 't1', parent: 's1', kind: 'role', status: 'vacant' }, { id: 's3' });
    const api = mockApi({ ...routes(), [`POST ${M('team-seats')}`]: created });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Add under Head of sales' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add seat' }));
    expect(within(dialog).getByText('Give the seat a title.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/Title/), 'SDR');
    await userEvent.type(within(dialog).getByLabelText('Monthly cost'), '-5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add seat' }));
    expect(within(dialog).getByText('Enter an amount of 0 or more.')).toBeInTheDocument();
    expect(api.to(`POST ${M('team-seats')}`)).toHaveLength(0);
    await userEvent.clear(within(dialog).getByLabelText('Monthly cost'));
    await userEvent.type(within(dialog).getByLabelText('Monthly cost'), '45000');
    await userEvent.type(within(dialog).getByLabelText('Department'), 'Sales');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add seat' }));
    await vi.waitFor(() => expect(api.to(`POST ${M('team-seats')}`)).toHaveLength(1));
    expect(api.to(`POST ${M('team-seats')}`)[0]!.body).toEqual({
      values: {
        title: 'SDR', kind: 'role', person: null, department: 'Sales', employmentType: null, status: 'vacant', monthlyCost: 45000, sortOrder: null,
        responsibilities: null, notes: null, structure: 't1', parent: 's1',
      },
    });
  });

  it('edits a seat with its version, and removes a seat with nothing under it', async () => {
    const api = mockApi({
      ...routes(),
      [`PUT ${M('team-seats')}/s2`]: { ...rep, values: { ...rep.values, title: 'Senior AE' } },
      [`DELETE ${M('team-seats')}/s2`]: { status: 204 },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    open();
    await userEvent.click(await screen.findByText('Account executive'));
    const panel = screen.getByLabelText('Seat');
    await userEvent.click(within(panel).getByRole('button', { name: 'Edit seat' }));
    const dialog = screen.getByRole('dialog');
    const title = within(dialog).getByLabelText(/Title/);
    await userEvent.clear(title);
    await userEvent.type(title, 'Senior AE');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(api.to(`PUT ${M('team-seats')}/s2`)).toHaveLength(1));
    expect(api.to(`PUT ${M('team-seats')}/s2`)[0]!.body).toEqual({
      version: 2,
      values: {
        title: 'Senior AE', structure: 't1', parent: 's1', kind: 'role', person: null, department: null, employmentType: null, status: 'vacant',
        monthlyCost: 60000, sortOrder: null, responsibilities: null, notes: null,
      },
    });
    await userEvent.click(within(screen.getByLabelText('Seat')).getByRole('button', { name: 'Remove seat' }));
    await vi.waitFor(() => expect(api.to(`DELETE ${M('team-seats')}/s2`)).toHaveLength(1));
    expect(api.to(`DELETE ${M('team-seats')}/s2`)[0]!.query.get('version')).toBe('2');
  });

  it('keeps a seat with seats under it', async () => {
    mockApi(routes());
    open();
    await userEvent.click(await screen.findByText('Head of sales'));
    expect(within(screen.getByLabelText('Seat')).getByRole('button', { name: 'Remove seat' })).toBeDisabled();
    expect(screen.getByText('Move or remove the seats under this one before removing it.')).toBeInTheDocument();
  });

  it('creates the first team structure', async () => {
    const created = record({ name: 'Tech', active: true }, { id: 't2' });
    const api = mockApi({ [`GET ${M('team-structures')}`]: page([]), [`POST ${M('team-structures')}`]: created });
    open();
    expect(await screen.findByText('No team structures yet. Create one to start the org chart.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New team structure' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(within(dialog).getByText('Give the team a name.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText(/Name/), 'Tech');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await vi.waitFor(() => expect(api.to(`POST ${M('team-structures')}`)).toHaveLength(1));
    expect(api.to(`POST ${M('team-structures')}`)[0]!.body).toEqual({ values: { name: 'Tech', active: true } });
  });

  it('says when a structure has no seats, and shows load errors', async () => {
    mockApi({ ...routes([]), [`GET ${M('employees')}`]: page([]) });
    open();
    expect(await screen.findByText('No seats yet. Add the first one.')).toBeInTheDocument();
  });

  it('shows the error when structures cannot load', async () => {
    mockApi({ [`GET ${M('team-structures')}`]: { status: 500, body: { error: 'Structures are unavailable' } } });
    open();
    expect(await screen.findByText('Structures are unavailable')).toBeInTheDocument();
  });

  it('is not for members', () => {
    const api = mockApi({});
    renderPage(<OrgChart title="Org chart" />, member);
    expect(screen.getByText(/Only HR managers can open this/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});
