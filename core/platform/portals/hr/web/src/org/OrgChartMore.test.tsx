/** The org chart beyond the main paths: past structures, seat details, moving seats and failed saves. */
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { M, admin, asha, page } from '../fixtures.ts';
import { OrgChart } from './OrgChart.tsx';

const SLOW = 30_000;
const team = record({ name: 'Sales team', active: true }, { id: 't1' });
const head = record({ title: 'Head of sales', structure: 't1', kind: 'head', person: 'e1', status: 'filled', monthlyCost: 200000, sortOrder: 1 }, { id: 's1', version: 3 });
const rep = record({ title: 'Account executive', structure: 't1', parent: 's1', kind: 'role', status: 'vacant', monthlyCost: 60000 }, { id: 's2', version: 2 });
const routes = (seats = [head, rep], structures = [team]) => ({
  [`GET ${M('team-structures')}`]: page(structures),
  [`GET ${M('team-seats')}`]: page(seats),
  [`GET ${M('employees')}`]: page([asha]),
});
const open = (path?: string) => renderPage(<OrgChart title="Org chart" />, { ...admin, path });
const item = (name: string) => screen.getByRole('button', { name });
const card = (name: string) => item(name).closest<HTMLElement>('.MuiPaper-root')!;
const panel = () => screen.getByLabelText('Seat');
const dialog = () => screen.getByRole('dialog');
const valueOf = (term: string) => within(panel()).getByText(term, { selector: 'dt' }).nextElementSibling?.textContent;
const pick = async (field: HTMLElement, option: string) => {
  await userEvent.click(field);
  await userEvent.click(await screen.findByRole('option', { name: option }));
};
/** A fake DataTransfer that carries what dragstart puts on it. */
const transfer = () => {
  let data = '';
  return { setData: (_: string, value: string) => { data = value; }, getData: () => data };
};

describe('Org chart, more', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens the first structure when all are past, and switches to another', async () => {
    const old = record({ name: 'Old team', active: false }, { id: 't2' });
    const older = record({ name: 'Older team', active: false, description: 'Before the merger' }, { id: 't3' });
    const api = mockApi(routes([], [old, older]));
    open();
    expect(await screen.findByText('No seats yet. Add the first one.')).toBeInTheDocument();
    expect(api.to(`GET ${M('team-seats')}`)[0]!.query.get('f.structure')).toBe('t2');
    expect(screen.queryByText('Before the merger')).not.toBeInTheDocument();
    await pick(screen.getByLabelText('Team structure'), 'Older team (past)');
    expect(await screen.findByText('Before the merger')).toBeInTheDocument();
    await vi.waitFor(() => expect(api.to(`GET ${M('team-seats')}`).at(-1)!.query.get('f.structure')).toBe('t3'));
  });

  it('shows a seat’s details, leaves the unknown ones blank and closes the panel', async () => {
    const filled = record({
      title: 'Ops lead', structure: 't1', kind: 'role', person: 'e9', status: 'filled', department: 'Ops', employmentType: 'contract',
      responsibilities: 'Runs the floor', notes: 'Hired via agency',
    }, { id: 's5' });
    mockApi(routes([head, filled]));
    open();
    expect(await screen.findByText('Role')).toBeInTheDocument();
    const cost = screen.getByLabelText('Team cost');
    expect(within(cost).getByText('Seats').nextSibling).toHaveTextContent('2');
    await userEvent.click(item('Ops lead'));
    expect(valueOf('Person')).toBe('—');
    expect(valueOf('Reports to')).toBe('—');
    expect(valueOf('Department')).toBe('Ops');
    expect(valueOf('Employment')).toBe('Contract');
    expect(valueOf('Monthly cost')).toBe('—');
    expect(within(panel()).getByText('Runs the floor')).toBeInTheDocument();
    expect(within(panel()).getByText('Hired via agency')).toBeInTheDocument();
    await userEvent.click(within(panel()).getByRole('button', { name: 'Close' }));
    expect(screen.queryByLabelText('Seat')).not.toBeInTheDocument();
  });

  it('edits every field of a seat that had no kind or status', async () => {
    const plain = record({ title: 'Helper', structure: 't1' }, { id: 's4', version: 5 });
    const api = mockApi({ ...routes([plain]), [`PUT ${M('team-seats')}/s4`]: plain });
    open();
    await userEvent.click(await screen.findByText('Helper'));
    expect(valueOf('Kind')).toBe('—');
    expect(valueOf('Employment')).toBe('—');
    await userEvent.click(within(panel()).getByRole('button', { name: 'Edit seat' }));
    expect(within(dialog()).getByText('Role')).toBeInTheDocument();
    expect(within(dialog()).getByText('Open')).toBeInTheDocument();
    await pick(within(dialog()).getByLabelText('Kind'), 'AI agent');
    await pick(within(dialog()).getByLabelText('Status'), 'Filled');
    await pick(within(dialog()).getByLabelText('Person'), 'Asha Rao');
    await pick(within(dialog()).getByLabelText('Employment'), 'Intern');
    await userEvent.type(within(dialog()).getByLabelText('Order'), '3');
    await userEvent.type(within(dialog()).getByLabelText('Responsibilities'), 'Answers tickets');
    await userEvent.type(within(dialog()).getByLabelText('Notes'), 'Pilot');
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Save' }));
    await vi.waitFor(() => expect(api.to(`PUT ${M('team-seats')}/s4`)).toHaveLength(1));
    expect(api.to(`PUT ${M('team-seats')}/s4`)[0]!.body).toEqual({
      version: 5,
      values: {
        title: 'Helper', structure: 't1', kind: 'ai-agent', person: 'e1', department: null, employmentType: 'intern', status: 'filled',
        monthlyCost: null, sortOrder: 3, responsibilities: 'Answers tickets', notes: 'Pilot',
      },
    });
  }, SLOW);

  it('closes the seat form without saving', async () => {
    const api = mockApi(routes());
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Add at top' }));
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${M('team-seats')}`)).toHaveLength(0);
  });

  it('keeps a seat when the removal is not confirmed, and shows a failed removal until dismissed', async () => {
    const api = mockApi({ ...routes(), [`DELETE ${M('team-seats')}/s2`]: { status: 409, body: { error: 'Someone changed this seat' } } });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    open();
    await userEvent.click(await screen.findByText('Account executive'));
    await userEvent.click(within(panel()).getByRole('button', { name: 'Remove seat' }));
    expect(api.to(`DELETE ${M('team-seats')}/s2`)).toHaveLength(0);
    confirm.mockReturnValue(true);
    await userEvent.click(within(panel()).getByRole('button', { name: 'Remove seat' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Someone changed this seat');
    await userEvent.click(within(alert).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('moves a seat to the top by dragging it, and shows a failed move', async () => {
    const api = mockApi({ ...routes(), [`PUT ${M('team-seats')}/s2`]: { ...rep, values: { ...rep.values, parent: null } } });
    open();
    await screen.findByText('Account executive');
    const top = screen.getByText('Drop a card here to move it to the top.').parentElement!;
    const dt = transfer();
    fireEvent.dragStart(card('Account executive'), { dataTransfer: dt });
    fireEvent.drop(top, { dataTransfer: dt });
    await vi.waitFor(() => expect(api.to(`PUT ${M('team-seats')}/s2`)).toHaveLength(1));
    expect(api.to(`PUT ${M('team-seats')}/s2`)[0]!.body).toMatchObject({ version: 2, values: { parent: null } });

    api.set(`PUT ${M('team-seats')}/s2`, { status: 409, body: { error: 'Someone moved this seat' } });
    const again = transfer();
    fireEvent.dragStart(card('Account executive'), { dataTransfer: again });
    fireEvent.drop(top, { dataTransfer: again });
    expect(await screen.findByText('Someone moved this seat')).toBeInTheDocument();
  });

  it('creates a structure with a description and opens it, or closes the form without saving', async () => {
    const created = record({ name: 'Tech', description: 'Builders', active: true }, { id: 't2' });
    const api = mockApi({ ...routes(), [`POST ${M('team-structures')}`]: created });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'New team structure' }));
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Cancel' }));
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'New team structure' }));
    await userEvent.type(within(dialog()).getByLabelText(/Name/), 'Tech');
    await userEvent.type(within(dialog()).getByLabelText('Description'), 'Builders');
    api.set(`GET ${M('team-structures')}`, page([team, created]));
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Create' }));
    await vi.waitFor(() => expect(api.to(`POST ${M('team-structures')}`)).toHaveLength(1));
    expect(api.to(`POST ${M('team-structures')}`)[0]!.body).toEqual({ values: { name: 'Tech', active: true, description: 'Builders' } });
    expect(await screen.findByText('Builders')).toBeInTheDocument();
  }, SLOW);
});
