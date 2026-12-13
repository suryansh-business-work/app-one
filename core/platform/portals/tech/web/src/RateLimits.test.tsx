import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { emptyPage, M, options, TECH } from './fixtures.ts';
import { BlockedClients, NEW_RULE, RateLimits, Systems } from './RateLimits.tsx';

const login = record({ name: 'Login', enabled: true, mode: 'enforce', priority: 10, surface: 'all', app: '*', channel: 'all', keyBy: 'ip', algorithm: 'fixed-window', limit: 5, windowSeconds: 60 }, { id: 'r1' });
const rules = { items: [login], total: 1, page: 1, pageSize: 100 };

describe('Rate-limit rules', () => {
  it('lists the rules and checks the editor like the server', async () => {
    const api = mockApi({ [`GET ${M}/rate-limit-rules`]: rules, [`POST ${TECH}/rate-limits/rules`]: { status: 201, body: { rule: login } } });
    renderPage(<RateLimits title="Rate-limit rules" />, options());
    expect(await screen.findByText('5 per 60 s by IP address')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'New rule' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Name'), 'ab');
    await userEvent.clear(within(dialog).getByLabelText('Burst'));
    await userEvent.type(within(dialog).getByLabelText('Burst'), '5');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(await within(dialog).findByText('Give the rule a name of at least 3 characters.')).toBeInTheDocument();
    expect(within(dialog).getByText('A burst only applies to the token bucket.')).toBeInTheDocument();
    expect(api.to(`POST ${TECH}/rate-limits/rules`)).toHaveLength(0);

    await userEvent.type(within(dialog).getByLabelText('Name'), 'c');
    await userEvent.clear(within(dialog).getByLabelText('Burst'));
    await userEvent.type(within(dialog).getByLabelText('Burst'), '0');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    await screen.findByRole('button', { name: 'New rule' });
    expect(api.to(`POST ${TECH}/rate-limits/rules`)[0]?.body).toEqual({ ...NEW_RULE, name: 'abc' });
  });

  it('tests a request and simulates a rule', async () => {
    const api = mockApi({
      [`GET ${M}/rate-limit-rules`]: rules,
      [`POST ${TECH}/rate-limits/test`]: { outcome: 'counted', message: '1 rule(s) count this request.', rules: [{ id: 'r1', name: 'Login', matches: true, exempt: false, key: 'ip:10.0.0.1', mode: 'enforce', skipped: null }] },
      [`POST ${TECH}/rate-limits/simulate`]: { monitor: false, allowed: 1, refused: 1, steps: [
        { at: 0, allowed: true, cooling: false, count: 1, remaining: 0, retryAfter: 0 },
        { at: 1000, allowed: false, cooling: false, count: 2, remaining: 0, retryAfter: 59 },
      ] },
    });
    renderPage(<RateLimits title="Rate-limit rules" />, options());
    await userEvent.type(await screen.findByLabelText('IP address'), '10.0.0.1');
    await userEvent.click(screen.getByRole('button', { name: 'Test' }));
    expect(await screen.findByText('ip:10.0.0.1')).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText('Request times (ms after the first)'));
    await userEvent.type(screen.getByLabelText('Request times (ms after the first)'), '0, -5');
    await userEvent.click(screen.getByRole('button', { name: 'Simulate' }));
    expect(await screen.findByText('Pick a rule.')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Rule'));
    await userEvent.click(await screen.findByRole('option', { name: 'Login' }));
    await userEvent.click(screen.getByRole('button', { name: 'Simulate' }));
    expect(await screen.findByText('Times run from 0 ms.')).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText('Request times (ms after the first)'));
    await userEvent.type(screen.getByLabelText('Request times (ms after the first)'), '0 1000');
    await userEvent.click(screen.getByRole('button', { name: 'Simulate' }));
    expect(await screen.findByText('1 allowed, 1 refused.')).toBeInTheDocument();
    expect(screen.getByText('59 s')).toBeInTheDocument();
    expect(api.to(`POST ${TECH}/rate-limits/simulate`)[0]?.body).toEqual({ ruleId: 'r1', offsets: [0, 1000] });
  });
});

describe('Systems and blocked clients', () => {
  it('lists the calling systems', async () => {
    mockApi({ [`GET ${TECH}/rate-limits/systems`]: { systems: [{ surface: 'website', app: 'shop', breaches: 3, blocked: 1, ruleCount: 2, lastBlockedAt: null }] } });
    renderPage(<Systems title="Systems" />, options());
    const row = (await screen.findByText('shop')).closest('tr')!;
    expect(within(row).getByText('3')).toBeInTheDocument();
  });

  it('lifts a block', async () => {
    const blocked = record({ client: '10.0.0.1', surface: 'website', app: 'shop', status: 'blocked' }, { id: 'b1' });
    const api = mockApi({
      [`GET ${M}/blocked-clients`]: (call: { query: URLSearchParams }) => (call.query.get('f.status') === 'blocked' ? { ...emptyPage, items: [blocked], total: 1 } : emptyPage),
      [`POST ${TECH}/blocked/b1/lift`]: { client: blocked },
    });
    renderPage(<BlockedClients title="Blocked clients" />, options());
    const table = await screen.findByRole('table', { name: 'Blocked now' });
    await userEvent.click(within(table).getByRole('button', { name: 'Lift' }));
    expect(api.to(`POST ${TECH}/blocked/b1/lift`)).toHaveLength(1);
  });
});
