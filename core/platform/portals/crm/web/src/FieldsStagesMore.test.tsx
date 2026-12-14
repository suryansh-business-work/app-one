import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { CustomField, Stage, StagesAnswer } from './api.ts';
import { CustomFields } from './CustomFields.tsx';
import { CRM, definition, owner, stages } from './fixtures.ts';
import { LeadStages } from './LeadStages.tsx';

vi.setConfig({ testTimeout: 30_000 });

const offline = () => { throw 'offline'; };
const F = `${CRM}/settings/fields`;
const leadTypes = [{ value: 'business', label: 'Business' }, { value: 'creator', label: 'Creator' }];
const field = (over: Partial<CustomField>): CustomField => ({
  key: 'x', label: 'X', kind: 'text', options: [], multi: false, placeholder: '', defaultValue: '', hint: '', leadTypes: [], required: false, active: true, ...over,
});
const seats = field({ key: 'seats', label: 'Seats', kind: 'number', leadTypes: ['business'], active: false });
const vibe = field({ key: 'vibe', label: 'Vibe', kind: 'select', multi: true, options: [{ value: 'calm', label: 'Calm' }] });
const fieldsAnswer = { fields: [seats, vibe], revision: 2, leadTypes, canManage: true };

/** Closes the toast saying `text`, so the next one can show. */
async function dismiss(text: string) {
  const toast = (await screen.findByText(text)).closest('[role="alert"], [role="status"]') as HTMLElement;
  await userEvent.click(within(toast).getByRole('button', { name: 'Close', hidden: true }));
  await waitFor(() => expect(screen.queryByText(text)).not.toBeInTheDocument());
}

describe('Dynamic fields, more', () => {
  it('keeps a field when its delete is cancelled', async () => {
    const api = mockApi({ [`GET ${F}`]: fieldsAnswer });
    renderPage(<CustomFields title="Dynamic fields" />, { session: owner, definition });
    await userEvent.click((await screen.findAllByRole('button', { name: 'Delete' }))[0]!);
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls.filter((c) => c.method === 'DELETE')).toHaveLength(0);
    expect(screen.getByText('Seats')).toBeInTheDocument();
  });

  it('switches a field on, and shows a failed switch', async () => {
    const api = mockApi({ [`GET ${F}`]: fieldsAnswer, [`PUT ${F}/seats`]: { field: { ...seats, active: true }, revision: 3 } });
    renderPage(<CustomFields title="Dynamic fields" />, { session: owner, definition });
    await userEvent.click(await screen.findByLabelText('Seats active'));
    await dismiss('Field switched on');
    expect(api.to(`PUT ${F}/seats`)[0]!.body).toMatchObject({ key: 'seats', active: true });
    api.set(`PUT ${F}/seats`, { status: 409, body: { error: 'Someone else changed the fields.' } });
    await userEvent.click(screen.getByLabelText('Seats active'));
    await dismiss('Someone else changed the fields.');
    api.set(`PUT ${F}/seats`, offline);
    await userEvent.click(screen.getByLabelText('Seats active'));
    expect(await screen.findByText('Saving failed')).toBeInTheDocument();
  });

  it('moves a field down, and reorders by dragging one row onto another', async () => {
    const api = mockApi({ [`GET ${F}`]: fieldsAnswer, [`POST ${F}/reorder`]: { fields: [vibe, seats], revision: 3 } });
    renderPage(<CustomFields title="Dynamic fields" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Move Seats down' }));
    await waitFor(() => expect(api.to(`POST ${F}/reorder`)).toHaveLength(1));
    expect(api.to(`POST ${F}/reorder`)[0]!.body).toEqual({ keys: ['vibe', 'seats'] });

    const rows = within(screen.getByRole('table', { name: 'Dynamic fields' })).getAllByRole('row');
    // A drop without a drag, and a drop on the row itself, change nothing.
    fireEvent.drop(rows[2]!);
    fireEvent.dragStart(rows[1]!);
    expect(rows[1]).toHaveStyle({ opacity: '0.5' });
    fireEvent.drop(rows[1]!);
    expect(api.to(`POST ${F}/reorder`)).toHaveLength(1);
    fireEvent.dragStart(rows[2]!);
    fireEvent.dragOver(rows[1]!);
    fireEvent.drop(rows[1]!);
    await waitFor(() => expect(api.to(`POST ${F}/reorder`)).toHaveLength(2));
    expect(api.to(`POST ${F}/reorder`)[1]!.body).toEqual({ keys: ['vibe', 'seats'] });
  });

  it('edits a select field for every lead type: options, value, placeholder, hint, single choice, active', async () => {
    const api = mockApi({ [`GET ${F}`]: fieldsAnswer, [`PUT ${F}/vibe`]: { field: vibe, revision: 3 } });
    renderPage(<CustomFields title="Dynamic fields" />, { session: owner, definition });
    await userEvent.click((await screen.findAllByRole('button', { name: 'Edit' }))[1]!);
    const dialog = screen.getByRole('dialog', { name: 'Edit Vibe' });
    // One Leads set: a field shows on every lead type, so there is nothing to pick.
    expect(within(dialog).queryByRole('checkbox', { name: 'Business' })).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Single choice' }));
    // A value typed by hand stays when the label changes.
    fireEvent.change(within(dialog).getByLabelText('Option 1 value'), { target: { value: 'chill' } });
    fireEvent.change(within(dialog).getByLabelText('Option 1 label'), { target: { value: 'Calm & cosy' } });
    expect(within(dialog).getByLabelText('Option 1 value')).toHaveValue('chill');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add option' }));
    fireEvent.change(within(dialog).getByLabelText('Option 2 label'), { target: { value: 'Loud' } });
    fireEvent.change(within(dialog).getByLabelText('Option 2 value'), { target: { value: ' ' } });
    expect(within(dialog).getByLabelText('Option 1 label')).toHaveValue('Calm & cosy');
    fireEvent.change(within(dialog).getByLabelText('Placeholder (optional)'), { target: { value: 'Pick one' } });
    fireEvent.change(within(dialog).getByLabelText('Hint (optional)'), { target: { value: 'How it feels' } });
    await userEvent.click(within(dialog).getByRole('checkbox', { name: 'Active' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Field saved')).toBeInTheDocument();
    expect(api.to(`PUT ${F}/vibe`)[0]!.body).toEqual({
      key: 'vibe', label: 'Vibe', kind: 'select', multi: false, options: [{ value: 'chill', label: 'Calm & cosy' }, { value: 'loud', label: 'Loud' }],
      placeholder: 'Pick one', defaultValue: '', hint: 'How it feels', leadTypes: [], required: false, active: false,
    });
  });
});

const stagesAnswer = (list: Stage[] = stages): StagesAnswer => ({ stages: list, revision: 4, counts: {}, canManage: true });
const S = `${CRM}/settings/stages`;

describe('Lead stages, more', () => {
  it('shows why saving failed, a bare failure as "Saving failed", and closes the notice', async () => {
    const api = mockApi({ [`GET ${S}`]: stagesAnswer(), [`PUT ${S}`]: { status: 409, body: { error: 'Someone else changed the stages.' } } });
    renderPage(<LeadStages title="Lead stages" />, { session: owner, definition });
    const save = await screen.findByRole('button', { name: 'Save stages' });
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    expect(await screen.findByText('Someone else changed the stages.')).toBeInTheDocument();
    api.set(`PUT ${S}`, offline);
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    expect(await screen.findByText('Saving failed')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Saving failed')).not.toBeInTheDocument();
  });

  it('moves a stage up, and clears a number back to blank', async () => {
    const api = mockApi({ [`GET ${S}`]: stagesAnswer(), [`PUT ${S}`]: { ...stagesAnswer(), moved: 0 } });
    renderPage(<LeadStages title="Lead stages" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Move Contacted up' }));
    const target = screen.getAllByLabelText('Target days')[0]!;
    fireEvent.change(target, { target: { value: '5' } });
    fireEvent.change(target, { target: { value: '' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save stages' }));
    await waitFor(() => expect(api.to(`PUT ${S}`)).toHaveLength(1));
    const body = api.to(`PUT ${S}`)[0]!.body as { stages: Stage[] };
    expect(body.stages.map((s) => s.key)).toEqual(['contacted', 'new', 'qualified', 'converted', 'lost']);
    expect(body.stages[0]!.targetDays).toBeNull();
  });

  it('adds a stage at the end when there is no closed stage yet', async () => {
    mockApi({ [`GET ${S}`]: stagesAnswer(stages.filter((s) => s.outcome === 'open')) });
    renderPage(<LeadStages title="Lead stages" />, { session: owner, definition });
    expect(await screen.findAllByLabelText('Name')).toHaveLength(3);
    await userEvent.click(screen.getByRole('button', { name: 'Add stage' }));
    const names = screen.getAllByLabelText('Name');
    expect(names).toHaveLength(4);
    expect(names[3]).toHaveValue('');
    expect(screen.getByText('Exactly one stage must be the Won stage.')).toBeInTheDocument();
  });

  it('a bare suggestion failure reads "The suggestion failed"', async () => {
    mockApi({ [`GET ${S}`]: stagesAnswer(), [`POST ${S}/suggest`]: offline });
    renderPage(<LeadStages title="Lead stages" />, { session: owner, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Suggest stages' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Suggest' }));
    expect(await within(screen.getByRole('dialog')).findByText('The suggestion failed')).toBeInTheDocument();
  });
});
