import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { meAnswer, member, ME, profile } from './fixtures.ts';
import { MyRecord } from './MyRecord.tsx';

const page = () => renderPage(<MyRecord title="My record" />, { session: member });

describe('My record', () => {
  it('shows the job, contact, salary account and leave balances', async () => {
    mockApi({ [`GET ${ME}`]: meAnswer() });
    page();
    expect(await screen.findByRole('heading', { name: 'Asha Rao' })).toBeInTheDocument();
    expect(screen.getByText('EMP-0042')).toBeInTheDocument();
    expect(screen.getByText('••••9012')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Leave balances' })).toHaveTextContent('Casual8');
    expect(screen.getByRole('table', { name: 'Leave balances' })).toHaveTextContent('Unpaid');
  });

  it('says so when HR has not added the record yet', async () => {
    mockApi({ [`GET ${ME}`]: meAnswer({ profile: null, balances: null }) });
    page();
    expect(await screen.findByText('HR has not added your record yet')).toBeInTheDocument();
  });

  it('shows a failed load with a retry', async () => {
    const api = mockApi({ [`GET ${ME}`]: { status: 500, body: { error: 'The server is down.' } } });
    page();
    expect(await screen.findByText('The server is down.')).toBeInTheDocument();
    api.set(`GET ${ME}`, meAnswer());
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Asha Rao' })).toBeInTheDocument();
  });

  it('checks and saves the contact details', async () => {
    const api = mockApi({ [`GET ${ME}`]: meAnswer(), [`PUT ${ME}/contact`]: { profile } });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const email = screen.getByLabelText('Personal email');
    await userEvent.clear(email);
    await userEvent.type(email, 'not-an-email');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Enter a valid personal email')).toBeInTheDocument();
    expect(api.to(`PUT ${ME}/contact`)).toHaveLength(0);
    await userEvent.clear(email);
    await userEvent.type(email, 'asha@new.in');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByRole('heading', { name: 'Asha Rao' });
    expect(api.to(`PUT ${ME}/contact`)[0]?.body).toEqual({
      phone: '+91 98765 43210', personalEmail: 'asha@new.in', address: '12 MG Road', emergencyContact: 'Ravi 98765 00000',
    });
  });

  it('is read-only once the employment has ended', async () => {
    mockApi({ [`GET ${ME}`]: meAnswer({ profile: { ...profile, values: { ...profile.values, status: 'exited' } } }) });
    page();
    expect(await screen.findByText('Your employment has ended, so your record is read-only.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeDisabled();
  });
});
