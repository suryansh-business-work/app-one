import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, definition, member, owner, settings } from './fixtures.ts';
import { Settings } from './Settings.tsx';

const open = (session = owner) => renderPage(<Settings title="Settings" />, { definition, session });
const PUT = `PUT ${API}/tests-settings`;
const GET = `GET ${API}/tests-settings`;
const write = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Settings', () => {
  it('saves the weights, limits, bugs and days', async () => {
    const api = mockApi({ [GET]: settings, [PUT]: { ...settings, version: 4 } });
    open();
    expect(await screen.findByText(/Changed .* by asha@acme.com/)).toBeInTheDocument();
    write('Coverage', '20.4');
    write('High from', '90');
    write('Medium from', '70');
    write('Coverage a release needs (%)', '75');
    write('Days to keep runs from CI', '5');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Use weights from 0 to 100.')).toBeInTheDocument();
    expect(screen.getByText('Keep runs for 7 to 3650 days, or 0 for ever.')).toBeInTheDocument();
    expect(api.to(PUT)).toHaveLength(0);
    write('Coverage', '20');
    write('Days to keep runs from CI', '0');
    write('Times an app shows an error before it becomes a bug', '3');
    write('To write', '8');
    write('Ready', '4');
    write('Ready', '0');
    await userEvent.click(screen.getByRole('switch', { name: /A failed gate/ }));
    await userEvent.click(screen.getByRole('switch', { name: /Raise a bug by itself/ }));
    api.set(GET, { ...settings, version: 4, updatedAt: null });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect(api.to(PUT)[0]?.body).toEqual({
      version: 3,
      settings: { weights: { ...settings.settings.weights, coverage: 20 }, high: 90, medium: 70, minCoverage: 75, autoBugs: true, keepDays: 0, errorBugs: 3, codeGate: false, columnLimits: { 'to-write': 8 } },
    });
    await waitFor(() => expect(screen.queryByText(/Changed .* by/)).not.toBeInTheDocument());
  });

  it('shows what is wrong beside the field, and offers to reload after a conflict', async () => {
    const api = mockApi({ [GET]: settings, [PUT]: { status: 422, body: { error: 'Check the form.', fields: { high: 'High is above medium.', weights: 'Give at least one a weight.', columnLimits: 'This column is gone.' } } } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByText('High is above medium.')).toBeInTheDocument();
    expect(screen.getByText(/Give at least one a weight\./)).toBeInTheDocument();
    expect(screen.getByText(/This column is gone\./)).toBeInTheDocument();
    api.set(PUT, { status: 409, body: { error: 'Someone else changed the settings.' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(api.to(GET)).toHaveLength(2));
  });

  it('survives a lost connection while saving', async () => {
    const api = mockApi({ [GET]: settings });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }).then((button) => {
      api.set(PUT, () => { throw new Error('offline'); });
      return button;
    }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('is read-only for members', async () => {
    mockApi({ [GET]: settings });
    open(member);
    expect(await screen.findByText('Only an owner or an admin can change these.')).toBeInTheDocument();
    expect(screen.getByLabelText('High from')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('says when the settings cannot be read', async () => {
    mockApi({ [GET]: { status: 500, body: { error: 'Try later.' } } });
    open();
    expect(await screen.findByText('Try later.')).toBeInTheDocument();
  });
});
