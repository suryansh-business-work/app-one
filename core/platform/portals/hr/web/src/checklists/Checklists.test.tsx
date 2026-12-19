import { formatDate } from '@dashapp/platform-ui';
import { checkForm, mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, asha, HR, M, member, page, ravi } from '../fixtures.ts';
import { whenText, type Checklist, type OneList, type Template } from './api.ts';
import { Checklists } from './Checklists.tsx';
import { templateSchema } from './schemas.ts';

const joining: Template = { id: 't1', name: 'First week', purpose: 'joining', auto: true, steps: [{ label: 'Order a laptop', owner: 'it', days: -3 }, { label: 'Say hello', owner: 'manager', days: 0 }] };
const leaving: Template = { id: 't2', name: 'Goodbye', purpose: 'leaving', auto: false, steps: [{ label: 'Collect the badge', owner: 'hr', days: 1 }] };
const again: Template = { ...leaving, id: 't3', name: 'Exit of a manager', auto: true };
const step = { key: 's1', label: 'Order a laptop', owner: 'it', days: -3, due: '2020-01-01', done: false, by: null, at: null, note: null };
const list: Checklist = {
  id: 'c1', title: 'First week: Asha Rao', purpose: 'joining', employeeId: 'e1', employee: 'asha@acme.com', employeeName: 'Asha Rao', baseDate: '2026-12-01', status: 'open',
  steps: [step, { ...step, key: 's2', label: 'Say hello', owner: 'manager', due: '2999-01-01' }], createdAt: '2026-11-30T10:00:00Z', done: 0, total: 2, late: 1,
};
const exit: Checklist = { ...list, id: 'c2', title: 'Goodbye: Ravi Kumar', purpose: 'leaving', employeeName: 'Ravi Kumar', late: 0 };
const one = (c: Checklist, over: Partial<OneList> = {}): OneList => ({ ...c, held: [], ...over });
const routes = {
  [`GET ${HR}/checklists`]: { checklists: [list, exit, { ...list, id: 'c3', employeeName: 'Nia Old', status: 'done', late: 0, done: 2 }], templates: [joining, leaving, again] },
  [`GET ${M('employees')}`]: page([asha, ravi]),
  [`GET ${HR}/checklists/c1`]: one(list), [`GET ${HR}/checklists/c2`]: one(exit, { held: [{ id: 'd1', title: 'Laptop', issuedOn: null }] }),
};
const open = (path = '/o/acme/checklists') => renderPage(<Checklists title="Onboarding and exits" />, { ...admin, path });
const within_ = () => within(screen.getByRole('dialog'));

describe('Checklists', () => {
  it('lists open and finished ones and opens the steps', async () => {
    const api = mockApi(routes);
    open();
    expect(await screen.findByText('Asha Rao')).toBeInTheDocument();
    expect(screen.getByText('1 late')).toBeInTheDocument();
    expect(screen.getByText(`0 of 2 steps · last day ${formatDate('2026-12-01')}`)).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Open steps' })[0]!);
    const laptop = await screen.findByRole('checkbox', { name: 'Order a laptop' });
    expect(within_().getByText('Late')).toBeInTheDocument();
    api.set(`PUT ${HR}/checklists/c1/steps/s1`, one({ ...list, done: 1, steps: [{ ...step, done: true, by: 'asha@acme.com', at: '2026-12-02T10:00:00Z', note: 'On her desk' }, { ...list.steps[1]!, done: true, at: '2026-12-02T10:00:00Z' }] }));
    await userEvent.click(laptop);
    expect(await screen.findByText('On her desk')).toBeInTheDocument();
    expect(within_().getByText(/by asha@acme.com/)).toBeInTheDocument();
    expect(within_().getByText('1 of 2')).toBeInTheDocument();
    expect(api.to(`PUT ${HR}/checklists/c1/steps/s1`)[0]!.body).toEqual({ done: true });
    // The list behind it is read again.
    await waitFor(() => expect(api.to(`GET ${HR}/checklists`)).toHaveLength(2));
    await userEvent.click(within_().getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(screen.getByRole('tab', { name: /^Done/ }));
    expect(screen.getByText('Nia Old')).toBeInTheDocument();
  });

  it('names what someone who leaves still has, and says why a step cannot be ticked', async () => {
    mockApi({ ...routes, [`PUT ${HR}/checklists/c2/steps/s1`]: { status: 409, body: { error: 'Ravi Kumar still has: Laptop' } } });
    open();
    await userEvent.click((await screen.findAllByRole('button', { name: 'Open steps' }))[1]!);
    expect(await screen.findByText(/Still to be given back: Laptop/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Order a laptop' }));
    expect(await screen.findByText('Ravi Kumar still has: Laptop')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Order a laptop' })).not.toBeChecked();
  });

  it('removes a checklist after a question', async () => {
    const api = mockApi({ ...routes, [`DELETE ${HR}/checklists/c1`]: {} });
    open();
    await userEvent.click((await screen.findAllByRole('button', { name: 'Open steps' }))[0]!);
    await userEvent.click(await screen.findByRole('button', { name: 'Remove checklist' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: /^Remove/ })).getByRole('button', { name: 'Cancel' }));
    expect(api.to(`DELETE ${HR}/checklists/c1`)).toHaveLength(0);
    await userEvent.click(await screen.findByRole('button', { name: 'Remove checklist' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: /^Remove/ })).getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByRole('checkbox')).not.toBeInTheDocument());
    expect(api.to(`DELETE ${HR}/checklists/c1`)).toHaveLength(1);
  });

  it('starts one for somebody and opens it', async () => {
    const api = mockApi({ ...routes, [`POST ${HR}/checklists`]: { status: 201, body: list } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Start a checklist' }));
    await userEvent.click(within_().getByRole('button', { name: 'Start' }));
    expect(await within_().findByText('Choose who it is for.')).toBeInTheDocument();
    expect(within_().getByText('Choose a template.')).toBeInTheDocument();
    await userEvent.click(within_().getByRole('combobox', { name: /Employee/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Asha Rao (asha@acme.com)' }));
    await userEvent.click(within_().getByRole('combobox', { name: /Template/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'First week (Joining)' }));
    await userEvent.click(within_().getByRole('button', { name: 'Start' }));
    expect(await screen.findByRole('checkbox', { name: 'Say hello' })).toBeInTheDocument();
    expect(api.to(`POST ${HR}/checklists`)[0]!.body).toEqual({ employeeId: 'e1', templateId: 't1' });
  });

  it('closes the start form without starting', async () => {
    const api = mockApi(routes);
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Start a checklist' }));
    await userEvent.click(within_().getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.to(`POST ${HR}/checklists`)).toHaveLength(0);
  });

  it('says when there is nothing yet', async () => {
    mockApi({ ...routes, [`GET ${HR}/checklists`]: { checklists: [], templates: [] } });
    open();
    expect(await screen.findByText(/No checklist is open/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start a checklist' })).toBeDisabled();
    await userEvent.click(screen.getByRole('tab', { name: /^Templates/ }));
    expect(screen.getByText(/No templates/)).toBeInTheDocument();
  });

  it('is not for members', () => {
    const api = mockApi({});
    renderPage(<Checklists title="Onboarding and exits" />, member);
    expect(screen.getByText(/Only HR managers can open this/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});

describe('Checklist templates', () => {
  const templates = () => open('/o/acme/checklists?selectedtab=templates');

  it('makes one, with the server’s word at the wrong step', async () => {
    const api = mockApi({ ...routes, [`POST ${HR}/checklist-templates`]: { status: 422, body: { error: 'Check the highlighted fields.', fields: { 'steps.0.label': 'Say more' } } } });
    templates();
    await userEvent.click(await screen.findByRole('button', { name: 'New template' }));
    await userEvent.click(within_().getByRole('button', { name: 'Save' }));
    expect(await within_().findByText('Give the checklist a name.')).toBeInTheDocument();
    expect(within_().getByText('Say what to do.')).toBeInTheDocument();
    await userEvent.type(within_().getByLabelText(/^Name/), 'Interns');
    await userEvent.type(within_().getByLabelText(/What to do/), 'Show around');
    await userEvent.click(within_().getByRole('switch', { name: 'Start it by itself when someone is hired' }));
    await userEvent.click(within_().getByRole('button', { name: 'Add a step' }));
    await userEvent.type(within_().getAllByLabelText(/What to do/)[1]!, 'Ask how it went');
    await userEvent.click(within_().getByRole('button', { name: 'Save' }));
    expect(await within_().findByText('Say more')).toBeInTheDocument();
    api.set(`POST ${HR}/checklist-templates`, { status: 201, body: joining });
    await userEvent.type(within_().getAllByLabelText(/What to do/)[0]!, '!');
    await userEvent.click(within_().getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('The template is saved.', undefined, { timeout: 10_000 })).toBeInTheDocument();
    expect(api.to(`POST ${HR}/checklist-templates`)[1]!.body).toEqual({
      name: 'Interns', purpose: 'joining', auto: true, steps: [{ label: 'Show around!', owner: 'hr', days: 0 }, { label: 'Ask how it went', owner: 'hr', days: 0 }],
    });
  }, 30_000);

  it('changes one and removes one', async () => {
    const api = mockApi({ ...routes, [`PUT ${HR}/checklist-templates/t2`]: leaving, [`DELETE ${HR}/checklist-templates/t1`]: { status: 500, body: { error: 'Not now' } } });
    templates();
    expect(await screen.findByText('Starts by itself when an exit is recorded.')).toBeInTheDocument();
    expect(screen.getByText('Starts only when HR starts it.')).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Edit' })[1]!);
    expect(within_().getByRole('switch', { name: 'Start it by itself when an exit is recorded' })).not.toBeChecked();
    await userEvent.click(within_().getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Edit' })[1]!);
    await userEvent.click(within_().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.to(`PUT ${HR}/checklist-templates/t2`)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const remove = async (answer: string) => {
      await userEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]!);
      const asked = await screen.findByRole('dialog', { name: 'Remove “First week”?' });
      await userEvent.click(within(asked).getByRole('button', { name: answer }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    };
    await remove('Cancel');
    expect(api.to(`DELETE ${HR}/checklist-templates/t1`)).toHaveLength(0);
    await remove('Remove');
    expect(await screen.findByText('Not now', undefined, { timeout: 10_000 })).toBeInTheDocument();
    const before = api.to(`GET ${HR}/checklists`).length;
    api.set(`DELETE ${HR}/checklist-templates/t1`, {});
    await remove('Remove');
    await waitFor(() => expect(api.to(`GET ${HR}/checklists`).length).toBeGreaterThan(before));
  }, 30_000);

  it('says the days in words and checks them', () => {
    expect(whenText('joining', -3)).toBe('3 days before the joining day');
    expect(whenText('leaving', 1)).toBe('1 day after the last day');
    expect(whenText('leaving', 0)).toBe('On the last day');
    const made = (days: string) => checkForm(templateSchema, { name: 'A', purpose: 'joining', auto: false, steps: [{ label: 'B', owner: 'hr', days }] }).errors;
    expect(made('-3')).toEqual({});
    expect(made('1.5')).toHaveProperty(['steps.0.days']);
  });
});
