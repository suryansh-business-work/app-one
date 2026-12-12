import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { FlagRow } from './api.ts';
import { FeatureFlags, ordered } from './FeatureFlags.tsx';
import { options, TECH } from './fixtures.ts';

const row = (values: Record<string, unknown>, id: string, extra: Partial<FlagRow> = {}): FlagRow => ({
  ...record(values, { id }),
  effective: values.enabled === true,
  groupKey: null,
  children: 0,
  ...extra,
});
const group = row({ key: 'checkout', name: 'Checkout', enabled: false, rolloutPercent: 100 }, 'g1', { children: 1 });
const child = row({ key: 'new-cart', name: 'New cart', enabled: true, group: 'g1', rolloutPercent: 25, environments: ['staging'] }, 'c1', { effective: false, groupKey: 'checkout' });
const loose = row({ key: 'dark-mode', name: 'Dark mode', enabled: true }, 'l1');
const page = () => renderPage(<FeatureFlags title="Feature flags" />, options());

describe('Feature flags', () => {
  it('orders groups before the flags inside them', () => {
    expect(ordered([child, loose, group]).map((o) => [o.flag.id, o.depth])).toEqual([['g1', 0], ['c1', 1], ['l1', 0]]);
  });

  it('shows a flag under an off group as off', async () => {
    mockApi({ [`GET ${TECH}/flags`]: { items: [group, child, loose] } });
    page();
    const table = await screen.findByRole('table', { name: 'Feature flags' });
    const cart = within(table).getByText('new-cart').closest('tr')!;
    expect(within(cart).getByText('Group off')).toBeInTheDocument();
    expect(within(cart).getByText('25%')).toBeInTheDocument();
    expect(within(cart).getByText('Staging')).toBeInTheDocument();
    expect(within(table).getByText('Group of 1')).toBeInTheDocument();
  });

  it('switches a flag with its version', async () => {
    const api = mockApi({ [`GET ${TECH}/flags`]: { items: [loose] }, [`POST ${TECH}/flags/l1/toggle`]: { flag: loose } });
    page();
    await userEvent.click(await screen.findByRole('switch', { name: 'Switch dark-mode' }));
    expect(api.to(`POST ${TECH}/flags/l1/toggle`)[0]?.body).toEqual({ enabled: false, version: 1 });
  });

  it('checks the key and the emails before creating', async () => {
    const api = mockApi({ [`GET ${TECH}/flags`]: { items: [group] }, [`POST ${TECH}/flags`]: { status: 201, body: { flag: loose } } });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'New flag' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Key'), 'Bad Key');
    await userEvent.type(within(dialog).getByLabelText('Always on for'), 'not-an-email');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(await within(dialog).findByText('Key may contain lowercase letters, digits, dashes and underscores')).toBeInTheDocument();
    expect(within(dialog).getByText('Name is required')).toBeInTheDocument();
    expect(within(dialog).getByText('"not-an-email" is not an email address.')).toBeInTheDocument();
    expect(api.to(`POST ${TECH}/flags`)).toHaveLength(0);

    await userEvent.clear(within(dialog).getByLabelText('Key'));
    await userEvent.type(within(dialog).getByLabelText('Key'), 'dark-mode');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Dark mode');
    await userEvent.clear(within(dialog).getByLabelText('Always on for'));
    await userEvent.type(within(dialog).getByLabelText('Always on for domains'), 'acme.com');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await screen.findByRole('button', { name: 'New flag' });
    expect(api.to(`POST ${TECH}/flags`)[0]?.body).toMatchObject({ key: 'dark-mode', name: 'Dark mode', includeDomains: ['acme.com'], rolloutPercent: 100, group: null });
  });

  it('says what one person gets', async () => {
    mockApi({
      [`GET ${TECH}/flags`]: { items: [loose] },
      [`POST ${TECH}/flags/evaluate`]: { decisions: [{ key: 'dark-mode', name: 'Dark mode', on: true, reason: 'On for everyone.' }] },
    });
    page();
    await userEvent.type(await screen.findByLabelText('Email'), 'bad');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('Enter an email address like name@example.com.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Email'));
    await userEvent.type(screen.getByLabelText('Email'), 'ana@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Check' }));
    expect(await screen.findByText('On for everyone.')).toBeInTheDocument();
  });
});
