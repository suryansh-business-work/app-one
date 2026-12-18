import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { API, admin, settings } from '../fixtures.ts';
import { CareerSettings } from './CareerSettings.tsx';

vi.setConfig({ testTimeout: 30_000 });

const GET = `GET ${API}/careers/settings`;
const PUT = `PUT ${API}/careers/settings`;
const open = () => renderPage(<CareerSettings title="Settings" />, admin);

describe('Careers settings', () => {
  it('shows the defaults until somebody saves', async () => {
    mockApi({ [GET]: { settings: { ...settings, hrEmail: '' }, record: null } });
    open();
    expect(await screen.findByText(/These are the defaults/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Close new posts after/)).toHaveValue(30);
  });

  it('checks the form before saving', async () => {
    const api = mockApi({ [GET]: { settings: { ...settings, hrEmail: '' }, record: null } });
    open();
    await userEvent.type(await screen.findByLabelText('HR phone'), '12ab');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(screen.getByText('HR email is required')).toBeInTheDocument();
    expect(screen.getByText('HR contact must be digits with optional + prefix')).toBeInTheDocument();
    expect(api.to(PUT)).toHaveLength(0);
  });

  it('saves the values with the version', async () => {
    const saved = record({ name: 'default', hrEmail: 'hr@acme.com' }, { id: 'c1', version: 2 });
    const api = mockApi({ [GET]: { settings, record: saved }, [PUT]: { settings, record: saved } });
    open();
    await userEvent.click(await screen.findByLabelText('Ask for a phone number'));
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await vi.waitFor(() => expect(api.to(PUT)).toHaveLength(1));
    expect(api.to(PUT)[0]!.body).toEqual({
      values: { hrEmail: 'hr@acme.com', hrName: 'Meera', hrPhone: null, countryCode: 'IN', defaultExpiryDays: 30, showClosedJobs: false, showApplicantCount: false, requirePhone: true, requireResume: false, notifyHr: true, confirmApplicants: true },
      version: 2,
    });
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
  });

  it('shows a failed save', async () => {
    mockApi({ [GET]: { settings, record: null }, [PUT]: { status: 422, body: { error: 'Check the fields', fields: { hrEmail: 'Enter a valid HR email' } } } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Enter a valid HR email')).toBeInTheDocument();
  });

  it('shows the error when the settings cannot load', async () => {
    mockApi({ [GET]: { status: 500, body: { error: 'Settings are unavailable' } } });
    open();
    expect(await screen.findByText('Settings are unavailable')).toBeInTheDocument();
  });

  it('writes the country code in capitals', async () => {
    mockApi({ [GET]: { settings: { ...settings, countryCode: '' }, record: null } });
    open();
    await userEvent.type(await screen.findByLabelText(/Country code/), 'us');
    expect(screen.getByLabelText(/Country code/)).toHaveValue('US');
  });

  it('says when someone else changed the settings', async () => {
    mockApi({ [GET]: { settings, record: null }, [PUT]: { status: 409, body: { error: 'Conflict' } } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Someone else changed the settings. Reload to see their changes.')).toBeInTheDocument();
  });

  it('shows a save that never reached the server', async () => {
    mockApi({ [GET]: { settings, record: null }, [PUT]: () => { throw new TypeError('Network is down'); } });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Network is down')).toBeInTheDocument();
  });
});
