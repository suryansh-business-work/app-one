import { checkForm } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Billing, PERSON_RATE, PROJECT_RATE, used } from './Billing.tsx';
import { bill, billed, boss, click, confirm, exported, H, open, pick, showTables, type } from './test/fixtures.ts';

const RATES = 'PUT billing/rates';
const PROJECTS = [
  billed({ budgetHours: 40, budgetAmount: 900 }),
  billed({ id: 'p2', name: 'Inside', client: '', billable: false, amount: 0, rate: null, people: [], budgetHours: 22 }),
  billed({ id: 'p3', name: '', unpriced: true, rate: null, amount: 0, budgetHours: 100, people: [{ email: 'ben@acme.com', name: 'Ben Roy', ms: H, rate: null, amount: 0 }] }),
  billed({ id: '', name: '', client: '' }),
];
const show = (routes: Record<string, unknown> = {}) => open(<Billing title="Billing" />, boss(), { 'GET billing': bill(PROJECTS), ...routes });

test('what a rate and a budget may be', () => {
  expect(checkForm(PROJECT_RATE, { billable: true, rate: '', budgetHours: '', budgetAmount: '' }).value).toEqual({ billable: true, rate: null, budgetHours: null, budgetAmount: null });
  expect(checkForm(PERSON_RATE, { rate: '50', pay: '30.5' }).value).toEqual({ rate: 50, pay: 30.5 });
  expect(checkForm(PERSON_RATE, { rate: '-5', pay: '' }).errors.rate).toBeTruthy();
  expect(used({ budgetHours: null, budgetAmount: null, usedMs: H, usedAmount: 5 })).toBeNull();
});

test('projects with what they are worth, and their rate and budget', async () => {
  const { sent } = show({ [RATES]: {} });
  expect(await screen.findByText('Over budget: 111%')).toBeInTheDocument();
  expect(screen.getByText('91%')).toBeInTheDocument();
  expect(screen.getByText('Not billed')).toBeInTheDocument();
  expect(screen.getByText('Rate missing')).toBeInTheDocument();
  expect(screen.getByText('A project that is gone')).toBeInTheDocument();
  const csv = await exported();
  expect(csv).toMatch(/Website,Globex,10,500,.*50.*,111/);
  expect(csv).toMatch(/A project that is gone,Globex,10,0,Rate missing,20/);
  fireEvent.click(screen.getByText('Website'));
  expect(await screen.findByRole('table', { name: 'Who worked on it' })).toHaveTextContent('Ben Roy');
  expect(screen.getByText('20 h of 40 h')).toBeInTheDocument();
  click('Change rate and budget');
  type('An hour costs the client', '60');
  click('Save');
  await waitFor(() => expect(sent(RATES)[0]?.body).toEqual({ kind: 'project', id: 'p1', billable: true, rate: 60, budgetHours: 40, budgetAmount: 900 }));
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Save' })).toBeNull());
  click('Change rate and budget');
  click('Cancel');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull());
  click('Close');
  await waitFor(() => expect(screen.queryByRole('table', { name: 'Who worked on it' })).toBeNull());
  fireEvent.click(screen.getByText('Inside'));
  expect(await screen.findByText('20 h of 22 h')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Draft an invoice' })).toBeNull();
  click('Close');
  await waitFor(() => expect(screen.queryByText('Budget used', { selector: 'dt' })).toBeNull());
  fireEvent.click(screen.getByText('No project'));
  expect(await screen.findByRole('table', { name: 'Who worked on it' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Change rate and budget' })).toBeNull();
});

test('asks Finance for a draft invoice', async () => {
  const { api, sent } = show({ 'POST billing/invoices': { status: 409, body: { error: 'Finance was asked for these days already.' } } });
  fireEvent.click(await screen.findByText('Website'));
  click('Draft an invoice');
  await confirm('Cancel');
  click('Draft an invoice');
  await confirm('Ask Finance');
  expect(await screen.findByText('Finance was asked for these days already.')).toBeInTheDocument();
  api.set('POST /api/o/acme/billing/invoices', {});
  click('Draft an invoice');
  await confirm('Ask Finance');
  expect(await screen.findByText('Finance was asked for the draft.')).toBeInTheDocument();
  expect(sent('POST billing/invoices')).toHaveLength(2);
  expect(sent('POST billing/invoices')[0]!.body).toMatchObject({ project: 'p1' });
});

test('people, what their hours are worth, and both of their rates', async () => {
  const ida = billed({ id: 'p5', name: 'Shop', people: [{ email: 'ida@acme.com', name: 'Ida Moe', ms: 2 * H, rate: 70, amount: 140 }] });
  const { sent } = show({ [RATES]: {}, 'GET billing': bill([...PROJECTS, ida]) });
  fireEvent.click(await screen.findByRole('tab', { name: 'People and rates' }));
  expect(await screen.findByRole('table', { name: 'Rates per person' })).toBeInTheDocument();
  showTables();
  expect(await exported()).toContain('Ida Moe,2,140,70,30');
  fireEvent.click(screen.getAllByText('Ida Moe').at(-1)!);
  expect(await screen.findByLabelText('An hour earns the person')).toHaveValue('30');
  type('An hour earns the person', '35');
  click('Save');
  await waitFor(() => expect(sent(RATES).map((c) => c.body)).toEqual([
    { kind: 'person', id: 'ida@acme.com', rate: 70, billable: true, budgetHours: null, budgetAmount: null },
    { kind: 'pay', id: 'ida@acme.com', rate: 35, billable: true, budgetHours: null, budgetAmount: null },
  ]));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getAllByText('Ben Roy').at(-1)!);
  expect(await screen.findByLabelText('An hour earns the person')).toHaveValue('');
  click('Cancel');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

test('another period, with nothing to bill', async () => {
  const { sent } = show({ 'GET billing': bill([], { rates: [], amount: 0 }) });
  expect(await screen.findByText('Nobody worked in these days.')).toBeInTheDocument();
  await pick('Period', 'This week');
  await waitFor(() => expect(sent('GET billing').length).toBeGreaterThan(1));
  fireEvent.click(await screen.findByRole('tab', { name: 'People and rates' }));
  expect(await screen.findByText(/^Nobody has tracking access yet/)).toBeInTheDocument();
});
