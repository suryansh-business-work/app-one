import { mockApi } from '@dashapp/platform-ui/testing';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { INVALID, preferenceToken, PublicPreferences } from './PublicPreferences.tsx';

const page = {
  kind: 'preferences', org: { name: 'Acme', logo: null as string | null },
  page: {
    email: 'ravi@acme.com', always: [{ category: 'billing', label: 'Billing', about: 'Invoices' }],
    categories: [{ category: 'marketing', label: 'Offers', about: 'News and offers', subscribed: true }, { category: 'support', label: 'Support', about: 'Answers to you', subscribed: false }],
  },
};
const PATH = '/api/t/tok_1';

describe('the public preferences page', () => {
  it('reads the token of its address', () => {
    expect(preferenceToken('/s/tok_1')).toBe('tok_1');
    expect(preferenceToken('/s/tok_1/')).toBe('tok_1');
    expect(preferenceToken('/o/acme')).toBeNull();
  });

  it('switches a kind of email off with a reason, and back on', async () => {
    const api = mockApi({ [`GET ${PATH}`]: page, [`POST ${PATH}`]: { changed: 1 } });
    render(<PublicPreferences token="tok_1" />);
    const offers = await screen.findByRole('switch', { name: 'Offers' });
    expect(offers).toBeChecked();
    expect(screen.getByText('Choose what Acme may send to ravi@acme.com.')).toBeInTheDocument();
    expect(screen.getByText(/You always get: Billing\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await userEvent.click(offers);
    await userEvent.click(screen.getByRole('combobox', { name: /Why/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'Too many emails' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Your choice is saved.')).toBeInTheDocument();
    expect(api.to(`POST ${PATH}`)[0]!.body).toEqual({ choices: { marketing: false, support: false }, reason: 'too-many' });
    expect(screen.getByRole('button', { name: 'Switch everything off' })).toBeDisabled();
    await userEvent.click(offers);
    expect(screen.queryByText('Your choice is saved.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Your choice is saved.');
    expect(api.to(`POST ${PATH}`)[1]!.body).toEqual({ choices: { marketing: true, support: false }, reason: '' });
  });

  it('switches everything off at once, and says when a save fails', async () => {
    const api = mockApi({ [`GET ${PATH}`]: { ...page, org: { name: 'Acme', logo: '/logo.png' }, page: { ...page.page, always: [] } }, [`POST ${PATH}`]: { status: 500, body: { error: 'Try again in a minute.' } } });
    render(<PublicPreferences token="tok_1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Switch everything off' }));
    expect(screen.queryByText(/You always get/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Try again in a minute.')).toBeInTheDocument();
    expect(api.to(`POST ${PATH}`)[0]!.body).toEqual({ choices: { marketing: false, support: false }, reason: '' });
  });

  it('says when the link no longer works, and drops an answer that comes too late', async () => {
    mockApi({});
    const view = render(<PublicPreferences token="tok_1" />);
    expect(await screen.findByText(INVALID)).toBeInTheDocument();
    view.unmount();
    render(<PublicPreferences token="tok_1" />).unmount();
    mockApi({ [`GET ${PATH}`]: page });
    render(<PublicPreferences token="tok_1" />).unmount();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('main')).not.toBeInTheDocument();
  });
});
