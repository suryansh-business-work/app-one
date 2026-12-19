/** What a seat pays and its scorecard: the dialogs, and how the panel shows them. */
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, page } from '../fixtures.ts';
import { SEAT, SEATS, SLOW, after, dialog, digits, head, panel, pick, press, rep, routes, type } from './fixtures.ts';
import { OrgChart } from './OrgChart.tsx';

const pay = [
  { label: 'Salary', kind: 'fixed', every: 'month', amount: 50000 },
  { label: 'Incentive', kind: 'variable', every: 'month', amount: 5000, min: 0, max: 12000, note: 'On target' },
];
const kras = [{
  title: 'New business', description: 'Wins deals', weight: 100,
  kpis: [{ name: 'Deals', unit: 'deals', target: 5, every: 'month', weight: 60 }, { name: 'Reviews', unit: null, target: null, every: 'quarter', weight: 40 }],
}];
const full = after(rep, { payLines: JSON.stringify(pay), monthlyCost: 55000, kras: JSON.stringify(kras) });
const open = () => renderPage(<OrgChart title="Org chart" />, { ...admin, path: '/o/acme?structure=t1&seat=s2' });
const box = (name: string, label: string | RegExp) => within(within(dialog()).getByRole('group', { name })).getAllByLabelText(label)[0]!;
const body = (api: ReturnType<typeof mockApi>) => (api.to(`PUT ${SEAT('s2')}`).at(-1)!.body as { values: Record<string, unknown> }).values;

describe('what a seat pays', () => {
  it('works the monthly cost out from its lines', async () => {
    const api = mockApi({ ...routes(), [`PUT ${SEAT('s2')}`]: full });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit pay' }));
    await press(dialog(), 'Add pay');
    await press(dialog(), 'Save');
    expect(within(dialog()).getByText('Name this pay')).toBeInTheDocument();
    expect(within(dialog()).getByText('Enter an amount from 0 to 1,000,000,000')).toBeInTheDocument();
    await userEvent.type(box('Pay 1', /Name/), 'Bonus');
    await userEvent.type(box('Pay 1', /Amount/), '100000');
    await pick(box('Pay 1', 'Paid'), 'A year');
    await press(dialog(), 'Add pay');
    await userEvent.type(box('Pay 2', /Name/), 'Commission');
    await pick(box('Pay 2', 'Type'), 'Variable');
    await pick(box('Pay 2', 'Paid'), 'Per unit');
    expect(within(dialog()).getByText(/Not part of the monthly cost/)).toBeInTheDocument();
    await userEvent.type(box('Pay 2', /Expected amount/), '300');
    await userEvent.type(box('Pay 2', 'At least'), '400');
    await userEvent.type(box('Pay 2', 'At most'), '200');
    await userEvent.type(box('Pay 2', 'Note'), 'Each deal');
    await press(dialog(), 'Save');
    expect(within(dialog()).getByText('Not more than the expected amount')).toBeInTheDocument();
    expect(within(dialog()).getByText('Not less than the expected amount')).toBeInTheDocument();
    await type(box('Pay 2', 'At least'), '100');
    await type(box('Pay 2', 'At most'), '900');
    api.set(`GET ${SEATS}`, page([head, full]));
    await press(dialog(), 'Save');
    expect(await screen.findByRole('button', { name: 'Undo: Pay of Account executive' })).toBeInTheDocument();
    expect(body(api).monthlyCost).toBe(8333.33);
    expect(JSON.parse(body(api).payLines as string)).toEqual([
      { label: 'Bonus', kind: 'fixed', every: 'year', amount: 100000 },
      { label: 'Commission', kind: 'variable', every: 'unit', amount: 300, min: 100, max: 900, note: 'Each deal' },
    ]);
  }, SLOW);

  it('shows the lines, keeps the cost out of the seat form and clears both', async () => {
    const api = mockApi({ ...routes([head, full]), [`PUT ${SEAT('s2')}`]: rep });
    open();
    const lines = within(await screen.findByRole('list', { name: 'Pay' })).getAllByRole('listitem');
    expect(lines[0]).toHaveTextContent('Fixed · A month');
    expect(lines[1]).toHaveTextContent(/Variable · A month · from .*0.* · up to .*12,?000.* · On target/);
    await press(panel(), 'Edit seat');
    expect(within(dialog()).getByLabelText('Monthly cost')).toBeDisabled();
    await press(dialog(), 'Save');
    await waitFor(() => expect(api.to(`PUT ${SEAT('s2')}`)).toHaveLength(1));
    expect(body(api).monthlyCost).toBe(55000);

    await userEvent.click(await screen.findByRole('button', { name: 'Edit pay' }));
    expect(digits(within(dialog()).getByText(/^Monthly cost:/))).toMatch(/^55000(00)?$/);
    await press(dialog(), 'Remove Pay 2');
    await press(dialog(), 'Remove Pay 1');
    await press(dialog(), 'Save');
    await waitFor(() => expect(api.to(`PUT ${SEAT('s2')}`)).toHaveLength(2));
    expect(body(api)).toMatchObject({ payLines: null, monthlyCost: null });
  }, SLOW);
});

describe('the scorecard', () => {
  it('needs weights that come to 100 on both levels', async () => {
    const api = mockApi({ ...routes(), [`PUT ${SEAT('s2')}`]: full });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Edit scorecard' }));
    await press(dialog(), 'Add key result area');
    const area = 'Key result area 1';
    await press(dialog(), 'Save');
    expect(within(dialog()).getByText('Name this key result area')).toBeInTheDocument();
    expect(within(dialog()).getByText('Enter a weight from 0 to 100')).toBeInTheDocument();
    await userEvent.type(box(area, /Title/), 'New business');
    await userEvent.type(box(area, /Weight/), '90');
    await userEvent.type(box(area, 'Description'), 'Wins deals');
    await press(dialog(), 'Add KPI');
    await userEvent.type(box('KPI 1', /Name/), 'Deals');
    await userEvent.type(box('KPI 1', /Weight/), '60');
    await userEvent.type(box('KPI 1', 'Target'), '5');
    await userEvent.type(box('KPI 1', 'Unit'), 'deals');
    await pick(box('KPI 1', 'Measured'), 'Every quarter');
    expect(within(dialog()).getByText('KPI weights: 60 of 100')).toBeInTheDocument();
    expect(within(dialog()).getByText('Weights of the key result areas: 90 of 100')).toBeInTheDocument();
    await press(dialog(), 'Save');
    expect(within(dialog()).getByText('The weights of the key result areas must add up to 100.')).toBeInTheDocument();
    expect(within(dialog()).getByText('The weights of these KPIs must add up to 100.')).toBeInTheDocument();
    expect(api.to(`PUT ${SEAT('s2')}`)).toHaveLength(0);
    await type(box(area, /Weight/), '100');
    await type(box('KPI 1', /Weight/), '100');
    await press(dialog(), 'Save');
    expect(await screen.findByRole('button', { name: 'Undo: Scorecard of Account executive' })).toBeInTheDocument();
    expect(JSON.parse(body(api).kras as string)).toEqual([
      { title: 'New business', description: 'Wins deals', weight: 100, kpis: [{ name: 'Deals', unit: 'deals', target: 5, every: 'quarter', weight: 100 }] },
    ]);
  }, SLOW);

  it('shows the areas with their KPIs, and can be cleared', async () => {
    const plain = after(full, { kras: JSON.stringify([{ title: 'Training', weight: 100, kpis: [] }]) });
    const api = mockApi({ ...routes([head, full]), [`PUT ${SEAT('s2')}`]: plain });
    open();
    expect(await screen.findByRole('list', { name: 'New business' })).toHaveTextContent('Wins deals');
    const kpis = within(screen.getByRole('list', { name: 'KPIs of New business' })).getAllByRole('listitem');
    expect(kpis[0]).toHaveTextContent('Deals60%Target 5 deals · Every month');
    expect(kpis[1]).toHaveTextContent('Reviews40%Every quarter');
    api.set(`GET ${SEATS}`, page([head, plain]));
    await press(panel(), 'Edit scorecard');
    expect(box('KPI 2', 'Target')).toHaveValue(null);
    await press(dialog(), 'Save');
    expect(await screen.findByRole('list', { name: 'Training' })).toBeInTheDocument();
    await press(panel(), 'Edit scorecard');
    expect(box('Key result area 1', 'Description')).toHaveValue('');
    await press(dialog(), 'Remove Key result area 1');
    await press(dialog(), 'Save');
    await waitFor(() => expect(body(api).kras).toBeNull());
  }, SLOW);
});
