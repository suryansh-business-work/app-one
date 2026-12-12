import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { AppSettings, sample } from './AppSettings.tsx';
import { ADMIN, member, owner } from './fixtures.ts';

const PATH = `${ADMIN}/settings/app`;
const stored = record({ name: 'App settings', key: 'default', dateFormat: 'dd/MM/yyyy', timeFormat: 'HH:mm', timeZone: 'Asia/Kolkata', currency: 'INR', weekStart: 'monday', minSignupAge: 18, chatPortals: ['crm'], appsPortals: ['crm', 'hr'] }, { id: 's1', version: 7 });
const page = (session = owner) => renderPage(<AppSettings title="App settings" />, { session });

describe('App settings', () => {
  it('reads formats aloud', () => {
    expect(sample('dd MMM yyyy')).toBe('07 Mar 2026');
    expect(sample('d MMMM yyyy')).toBe('7 March 2026');
    expect(sample('hh:mm a')).toBe('02:05 PM');
    expect(sample('HH:mm:ss')).toBe('14:05:09');
    expect(sample('EEE, dd MMM yyyy')).toBe('Sat, 07 Mar 2026');
  });

  it('refuses a format with digits or markup', async () => {
    mockApi({ [`GET ${PATH}`]: { record: stored } });
    page();
    const date = await screen.findByLabelText('Date format');
    await userEvent.clear(date);
    await userEvent.type(date, 'dd<b>');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Use a date pattern of letters and separators, up to 40 characters')).toBeInTheDocument();
  });

  it('starts from the defaults with every portal on', async () => {
    mockApi({ [`GET ${PATH}`]: { record: null, defaults: { minSignupAge: 18 } } });
    page();
    expect(await screen.findByLabelText('Date format')).toHaveValue('dd MMM yyyy');
    expect(screen.getByText('Reads as 07 Mar 2026')).toBeInTheDocument();
    expect(screen.getByLabelText('Youngest age to sign up')).toHaveValue('18');
    expect(screen.getAllByRole('checkbox', { name: 'Finance' }).every((c) => (c as HTMLInputElement).checked)).toBe(true);
  });

  it('checks the age and the currency', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { record: stored } });
    page();
    const age = await screen.findByLabelText('Youngest age to sign up');
    await userEvent.clear(age);
    await userEvent.type(age, '0');
    await userEvent.clear(screen.getByLabelText('Currency'));
    await userEvent.type(screen.getByLabelText('Currency'), 'rupees');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Enter a whole number between 1 and 120')).toBeInTheDocument();
    expect(screen.getByText('Use a three-letter currency code like INR')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}`)).toHaveLength(0);
  });

  it('saves the settings at the stored version', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { record: stored }, [`PUT ${PATH}`]: { record: { ...stored, version: 8 } } });
    page();
    const age = await screen.findByLabelText('Youngest age to sign up');
    await userEvent.clear(age);
    await userEvent.type(age, '16');
    await userEvent.clear(screen.getByLabelText('Currency'));
    await userEvent.type(screen.getByLabelText('Currency'), 'usd');
    await userEvent.click(screen.getAllByRole('checkbox', { name: 'HR' })[0]!);
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${PATH}`)[0]?.body).toEqual({
      values: {
        name: 'App settings', dateFormat: 'dd/MM/yyyy', timeFormat: 'HH:mm', timeZone: 'Asia/Kolkata', currency: 'USD', weekStart: 'monday',
        minSignupAge: 16, chatPortals: ['crm', 'hr'], appsPortals: ['crm', 'hr'],
      },
      version: 7,
    });
  });

  it('shows a failed load and a read-only view', async () => {
    mockApi({ [`GET ${PATH}`]: { status: 500, body: { error: 'Settings are down' } } });
    const { unmount } = page();
    expect(await screen.findByText('Settings are down')).toBeInTheDocument();
    unmount();
    mockApi({ [`GET ${PATH}`]: { record: stored } });
    page(member);
    expect(await screen.findByLabelText('Currency')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save settings' })).not.toBeInTheDocument();
  });
});
