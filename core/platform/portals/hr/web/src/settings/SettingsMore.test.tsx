/** HR settings beyond the main paths: a record left at its defaults, every field edited, failed saves. */
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { HR, admin } from '../fixtures.ts';
import { Settings } from './Settings.tsx';

const SLOW = 30_000;
const open = () => renderPage(<Settings title="Settings" />, admin);
const bare = record({ name: 'default' }, { id: 's1', version: 1 });
const pick = async (field: HTMLElement, option: string) => {
  await userEvent.click(field);
  await userEvent.click(await screen.findByRole('option', { name: option }));
};
const retype = async (label: string, value: string) => {
  const field = screen.getByLabelText(label);
  await userEvent.clear(field);
  if (value) await userEvent.type(field, value);
};

describe('HR settings, more', () => {
  it('starts from the defaults and saves every field as edited', async () => {
    const api = mockApi({ [`GET ${HR}/settings`]: { settings: bare }, [`PUT ${HR}/settings`]: { settings: bare } });
    open();
    expect(await screen.findByLabelText('Code prefix')).toHaveValue('EMP');
    expect(screen.getByText('No departments yet.')).toBeInTheDocument();
    expect(screen.getByText('No locations yet.')).toBeInTheDocument();
    expect(screen.getByText('No template lines.')).toBeInTheDocument();
    expect(screen.getByText('January')).toBeInTheDocument();
    expect(screen.getByText('In the same month')).toBeInTheDocument();

    await retype('Code prefix', '');
    await retype('Next code number', '');
    await retype('Digits in the code', '');
    expect(screen.getByText('The next hire gets EMP-0001.')).toBeInTheDocument();
    await retype('Code prefix', 'hr');
    await retype('Digits in the code', '3');
    await retype('Next code number', '7');
    expect(screen.getByText('The next hire gets HR-007.')).toBeInTheDocument();

    await retype('Notice period (days)', '45');
    await retype('Probation (months)', '3');
    await userEvent.click(screen.getByRole('button', { name: 'Add Departments' }));
    expect(screen.getByText('No departments yet.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Add to departments'), 'Ops{Enter}');
    await userEvent.type(screen.getByLabelText('Add to departments'), 'Ops{Enter}');
    await userEvent.type(screen.getByLabelText('Add to departments'), 'Legal{Enter}');
    const departments = screen.getByLabelText('Departments');
    expect(within(departments).getAllByText('Ops')).toHaveLength(1);
    await userEvent.click(within(within(departments).getByText('Legal').closest('.MuiChip-root') as HTMLElement).getByTestId('CancelIcon'));
    expect(within(departments).queryByText('Legal')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('checkbox', { name: 'Sunday' }));
    await pick(screen.getByLabelText('Leave year starts in'), 'April');
    await retype('Leave can be backdated by (days)', '10');
    await retype('Balances tracked from leave year', '2024');
    await pick(screen.getByLabelText('Salary is paid'), 'In the next month');
    await retype('Pay day', '5');
    await retype('Draft the run (days before)', '3');

    await userEvent.click(screen.getByRole('button', { name: 'Add template line' }));
    await userEvent.type(screen.getByLabelText('Line 1 name'), 'Basic');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Linked to targets' }));
    await pick(screen.getByLabelText('Kind'), 'Deduction');
    expect(screen.getByRole('checkbox', { name: 'Linked to targets' })).not.toBeChecked();
    await pick(screen.getByLabelText('Kind'), 'Earning');
    await userEvent.type(screen.getByLabelText('Amount'), '25000');

    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${HR}/settings`)[0]!.body).toEqual({
      values: {
        codePrefix: 'HR', codeDigits: 3, nextCode: 7, defaultNoticeDays: 45, probationMonths: 3, departments: ['Ops'], locations: [],
        weeklyOffDays: ['sun'], leaveYearStartMonth: '4', backdateDays: 10, trackingStartYear: 2024, payTiming: 'next-month', payDay: 5, draftLeadDays: 3, autoDraft: false,
        salaryTemplate: JSON.stringify([{ label: 'Basic', kind: 'earning', amount: 25000 }]),
      },
    });
  }, SLOW);

  it('loads template amounts and shows a field error the server puts on the template', async () => {
    const withAmount = record({ name: 'default', salaryTemplate: JSON.stringify([{ label: 'Basic', kind: 'earning', amount: 25000 }]) }, { id: 's1' });
    mockApi({
      [`GET ${HR}/settings`]: { settings: withAmount },
      [`PUT ${HR}/settings`]: { status: 422, body: { error: 'Some values are not valid', fields: { salaryTemplate: 'At most 20 pay lines' } } },
    });
    open();
    expect(await screen.findByLabelText('Amount')).toHaveValue(25000);
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('At most 20 pay lines')).toBeInTheDocument();
    expect(screen.getByText('Some values are not valid')).toBeInTheDocument();
  });

  it('shows a failed save that names no field', async () => {
    mockApi({ [`GET ${HR}/settings`]: { settings: bare }, [`PUT ${HR}/settings`]: { status: 503, body: { error: 'Settings cannot be saved right now' } } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Settings cannot be saved right now')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save settings' })).toBeEnabled();
  });
});
