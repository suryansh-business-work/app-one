import { renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Config, Step } from './api.ts';
import { catalog, fill, pick, step } from './fixtures.ts';
import type { Offer } from './offers.ts';
import { StepForm } from './StepForm.tsx';

const OFFERS: Offer[] = [{ group: 'Run inputs', label: 'amount', ref: 'input.amount' }, { group: 'Run inputs', label: 'name', ref: 'input.name' }, { group: 'This run', label: 'today', ref: 'today' }];

function show(kind: string, config: Config = {}, disabled = false) {
  const changes = vi.fn();
  const now = { config: {} as Config, title: '' };
  function Page() {
    const [s, setS] = useState<Step>(step('a', kind, { config }));
    return (
      <StepForm step={s} catalog={catalog} offers={OFFERS} disabled={disabled} onChange={(patch, field) => {
        changes(field);
        setS({ ...s, ...patch });
        Object.assign(now, patch);
      }} />
    );
  }
  renderPage(<Page />);
  return { now, changes };
}

describe('the settings of a step', () => {
  it('say when the kind does not exist any more', () => {
    show('gone');
    expect(screen.getByText(/does not exist any more/)).toBeInTheDocument();
  });

  it('take a name, and values of the run where the cursor is', async () => {
    const { now, changes } = show('send_message', { subject: 'Hi ' });
    fill('Name of the step', 'Greet');
    expect(now.title).toBe('Greet');
    expect(screen.queryByLabelText('Provider template')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Insert a value into Subject' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'name' }));
    expect(now.config.subject).toContain('{{input.name}}');
    await userEvent.click(screen.getByRole('button', { name: 'Insert a value into To' }));
    await userEvent.keyboard('{Escape}');
    await pick('Channel', 'SMS');
    expect(now.config.channel).toBe('sms');
    expect(screen.getByLabelText('Provider template')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('switch', { name: 'Wait until it is sent' }));
    expect(now.config.wait).toBe(false);
    expect(changes).toHaveBeenLastCalledWith('wait');
  });

  it('ask for the wait between tries only when it tries again', () => {
    const { now } = show('send_message');
    expect(screen.queryByLabelText(/Wait before trying again/)).not.toBeInTheDocument();
    fill('Try again', '2');
    expect(now.config.retries).toBe(2);
    expect(screen.getByLabelText(/Wait before trying again/)).toBeInTheDocument();
    fill('Try again', '');
    expect(now.config.retries).toBeUndefined();
  });

  it('offer portals that may be changed, their modules and fields', async () => {
    const { now } = show('change_record', { values: [{ key: 'name', value: 5 }] });
    await userEvent.click(screen.getByRole('combobox', { name: /Portal/ }));
    expect(screen.queryByRole('option', { name: 'HR' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: 'CRM' }));
    expect(now.config.portal).toBe('crm');
    expect(screen.getByText('Such as leads.')).toBeInTheDocument();
    fill(/^What/, 'leads');
    expect(now.config.module).toBe('leads');
    const values = within(screen.getByRole('group', { name: 'Values' }));
    expect(values.getByLabelText('Value 1')).toHaveValue('5');
    await userEvent.click(values.getByRole('button', { name: 'Add a row' }));
    fill('Name 2', 'status');
    fill('Value 2', 'new');
    expect(now.config.values).toEqual([{ key: 'name', value: 5 }, { key: 'status', value: 'new' }]);
    await userEvent.click(values.getByRole('button', { name: 'Remove row 1 of Values' }));
    expect(now.config.values).toEqual([{ key: 'status', value: 'new' }]);
  });

  it('know nothing of the modules of a portal without any', () => {
    show('change_record');
    expect(screen.getByText('The module of that portal.')).toBeInTheDocument();
  });

  it('take rules, and no right side where there is none', async () => {
    const { now } = show('condition');
    await userEvent.click(screen.getByRole('button', { name: 'Add a rule' }));
    fill('Value 1', '{{input.amount}}');
    fill('With 1', '5');
    expect(now.config.rules).toEqual([{ left: '{{input.amount}}', op: 'equals', right: '5' }]);
    await userEvent.click(screen.getByRole('combobox', { name: 'Compare 1' }));
    expect(screen.queryByRole('option', { name: 'was changed' })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'near' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: 'is empty' }));
    expect(screen.queryByLabelText('With 1')).not.toBeInTheDocument();
  });

  it('take choices, with when to pick one for AI only', async () => {
    const { now } = show('ai_decide');
    await userEvent.click(screen.getByRole('button', { name: 'Add a choice' }));
    fill('Label 1', 'Yes');
    fill('Key 1', 'yes');
    fill('When 1', 'It burns');
    expect(now.config.options).toEqual([{ key: 'yes', label: 'Yes', when: 'It burns' }]);
  });

  it('start a question to a person with yes and no', async () => {
    const { now } = show('approval', { approvers: ['a@acme.com'] });
    expect(screen.getByLabelText('Label 2')).toHaveValue('Reject');
    expect(screen.queryByLabelText('When 1')).not.toBeInTheDocument();
    fill('Who may answer', 'a@acme.com\nb@acme.com');
    expect(now.config.approvers).toEqual(['a@acme.com', 'b@acme.com']);
    fill('Who may answer', '');
    expect(now.config.approvers).toEqual([]);
  });

  it('offer the live workflows', async () => {
    const { now } = show('run_workflow');
    await pick(/Workflow/, 'Welcome');
    expect(now.config.workflow).toBe('w2');
  });

  it('cannot be changed by others', () => {
    show('ai_decide', { options: [{ key: 'yes', label: 'Yes' }] }, true);
    expect(screen.getByLabelText('Label 1')).toBeDisabled();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
