import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { admin, definition, FIN, M, mockDownloads, pdfResponse, settingsAnswer, toast } from './fixtures.ts';
import { partsOf } from './ProfitReport.tsx';
import { newEntry, ProfitCalculator } from './ProfitCalculator.tsx';

vi.mock('react-chartjs-2', () => ({ Line: () => null, Bar: () => null, Doughnut: () => null, PolarArea: () => null }));
beforeEach(mockDownloads);

const result = {
  totalUnits: 30, payableUnits: 29, collectionTotal: 29000, taxAmount: 4423.73, netAmount: 24576.27, platformFeeAmount: 1228.81, channelCutAmount: 700.42,
  supplierReceives: 360, partnerReceives: 20022.34, businessRevenue: 4193.93, expenseTotal: 1000, supplierNet: 260, partnerNet: 19021.84, businessNet: 3593.93,
  partnerNetPercent: 65.59, scaled: { batches: 1, collectionTotal: 29000, businessNet: 3593.93, partnerNet: 19021.84, supplierNet: 260, expenseTotal: 1000 },
};
const totals = { batches: 1, collectionTotal: 29000, businessNet: 3593.93, partnerNet: 19021.84, supplierNet: 260, expenseTotal: 1000 };
const routes = (over: Record<string, unknown> = {}) => ({
  [`GET ${FIN}/settings`]: settingsAnswer({ gstPct: 12, platformFeePct: 7 }),
  [`GET ${M('profit-scenarios')}`]: { items: [], total: 0, page: 1, pageSize: 25 },
  [`POST ${FIN}/profit/calculate`]: { results: [result], totals },
  ...over,
});

describe('ProfitCalculator', () => {
  it('starts an offering from the default deductions', () => {
    const e = newEntry({ gstPct: 12, platformFeePct: 7 });
    expect(e).toMatchObject({ unitPrice: 1000, units: 30, taxPct: 12, platformFeePct: 7, channelCutPct: 3 });
    expect(newEntry(null, 2).label).toBe('Offering 2');
  });

  it('calculates on the server and shows who keeps what', async () => {
    const api = mockApi(routes());
    renderPage(<ProfitCalculator title="Profit calculator" />, { session: admin, definition });
    const price = await screen.findByLabelText('Price per unit (₹)');
    expect(screen.getByLabelText('Tax (%)')).toHaveValue(12);
    await userEvent.clear(price);
    await userEvent.type(price, '1000');
    await userEvent.click(screen.getByLabelText('The price includes'));
    await userEvent.click(await screen.findByRole('option', { name: 'Tax only' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }));
    await userEvent.type(screen.getByLabelText('What'), 'Materials');
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }));
    const results = await screen.findByRole('table', { name: 'Results' });
    expect(within(results).getByText('Business keeps')).toBeInTheDocument();
    expect(screen.getByText('65.59%')).toBeInTheDocument();
    const body = api.to(`POST ${FIN}/profit/calculate`)[0]?.body as { entries: Array<Record<string, unknown>> };
    expect(body.entries[0]).toMatchObject({ unitPrice: 1000, priceIncludes: 'tax', taxPct: 12, platformFeePct: 7, expenses: [{ key: 'Materials', label: 'Materials', amount: 0, borneBy: 'business' }] });
  });

  it('needs a name to save a scenario', async () => {
    const api = mockApi(routes({ [`POST ${FIN}/profit-scenarios`]: { record: record({ name: 'Workshop' }, { id: 's1' }), totals } }));
    renderPage(<ProfitCalculator title="Profit calculator" />, { session: admin, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Save scenario' }));
    expect(await screen.findByText('Name the scenario to save it.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Scenario name'), 'Workshop');
    await userEvent.click(screen.getByRole('button', { name: 'Save scenario' }));
    expect(await screen.findByText('Scenario saved.')).toBeInTheDocument();
    expect(api.to(`POST ${FIN}/profit-scenarios`)[0]?.body).toMatchObject({ name: 'Workshop', notes: '' });
  });

  it('opens a saved scenario, saves over it and saves it as a new one', async () => {
    const kept = record({ name: 'Expo', businessNet: 500, notes: 'For the fair', entries: JSON.stringify([{ label: 'Stall', unitPrice: 250, expenses: [{ key: 'Tent', label: 'Tent', amount: 90, borneBy: 'business' }] }, {}]) }, { id: 's7', version: 5 });
    const newer = { ...kept, version: 6 };
    const api = mockApi(routes({
      [`GET ${M('profit-scenarios')}`]: { items: [kept], total: 1, page: 1, pageSize: 100 },
      [`PUT ${FIN}/profit-scenarios/s7`]: { record: newer, totals }, [`POST ${FIN}/profit-scenarios`]: { record: { ...kept, id: 's8' }, totals },
    }));
    renderPage(<ProfitCalculator title="Profit calculator" />, { session: admin, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Open Expo' }));
    expect(screen.getAllByLabelText('Name').map((x) => (x as HTMLInputElement).value)).toEqual(['Stall', 'Offering 2']);
    expect(screen.getByLabelText('Scenario name')).toHaveValue('Expo');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('Scenario saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${FIN}/profit-scenarios/s7`)[0]?.body).toMatchObject({ name: 'Expo', notes: 'For the fair', version: 5, entries: [{ label: 'Stall', unitPrice: 250, units: 30, expenses: [{ key: 'Tent', label: 'Tent', amount: 90, borneBy: 'business' }] }, { label: 'Offering 2' }] });
    await userEvent.click(screen.getByRole('button', { name: 'Save as new' }));
    await waitFor(() => expect(api.to(`POST ${FIN}/profit-scenarios`)).toHaveLength(1));
  }, 20_000);

  it('reports the result as charts and a PDF, and emails a saved scenario to a colleague', async () => {
    expect(partsOf({ ...totals, businessNet: -20, collectionTotal: 20000 }).map((p) => p.label)).toEqual(['Partners keep', 'Suppliers keep', 'Expenses']);
    expect(partsOf(totals).at(-1)).toEqual({ label: 'Tax and channel', value: 5124.23 });
    const kept = record({ name: 'Expo', notes: 'For the fair', entries: JSON.stringify([{ label: '' }]) }, { id: 's7' });
    const pdf = `POST ${FIN}/profit/pdf`;
    const mail = `POST ${FIN}/profit-scenarios/s7/email`;
    const api = mockApi(routes({
      [`GET ${M('profit-scenarios')}`]: { items: [kept], total: 1, page: 1, pageSize: 100 }, [pdf]: pdfResponse, [mail]: { sent: true, to: 'ravi@acme.com' },
      'GET /api/o/acme/staff': { items: [{ email: 'ravi@acme.com', name: 'Ravi', role: 'member' }], total: 1 },
    }));
    renderPage(<ProfitCalculator title="Profit calculator" />, { session: admin, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Calculate' }));
    const card = (await screen.findByText('Report')).closest('.MuiPaper-root') as HTMLElement;
    expect(within(card).queryByRole('button', { name: 'Email it' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open Expo' }));
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }));
    const report = (await screen.findByText('Report')).closest('.MuiPaper-root') as HTMLElement;
    await userEvent.click(within(report).getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
    expect(api.to(pdf)[0]?.body).toMatchObject({ name: 'Expo', notes: 'For the fair', entries: [{ label: '', priceIncludes: 'both' }] });
    api.set(pdf, { status: 422, body: { error: 'Enter at most 50 offerings.' } });
    await userEvent.click(within(report).getByRole('button', { name: 'Download PDF' }));
    await toast('Enter at most 50 offerings.');
    api.set(pdf, () => new Response('oops', { status: 502 }));
    await userEvent.click(within(report).getByRole('button', { name: 'Download PDF' }));
    await toast('The PDF could not be made. Please try again.');
    await userEvent.click(within(report).getByRole('button', { name: 'Email it' }));
    const dialog = await screen.findByRole('dialog', { name: 'Email Expo' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await within(dialog).findByText('Choose who gets it.')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('To'), 'ravi');
    await userEvent.click(await screen.findByRole('option', { name: /Ravi/ }));
    await userEvent.clear(within(dialog).getByLabelText('To'));
    await userEvent.type(within(dialog).getByLabelText('To'), 'ravi');
    await userEvent.click(await screen.findByRole('option', { name: /Ravi/ }));
    await userEvent.type(within(dialog).getByLabelText('Your words'), 'Have a look');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send' }));
    await toast('The report is on its way.');
    expect(api.to(mail)[0]?.body).toEqual({ to: 'ravi@acme.com', note: 'Have a look' });
  }, 40_000);

  it('shows when the saved scenarios do not load', async () => {
    mockApi(routes({ [`GET ${M('profit-scenarios')}`]: { status: 500, body: { error: 'Scenarios are down.' } } }));
    renderPage(<ProfitCalculator title="Profit calculator" />, { session: admin, definition });
    expect((await screen.findAllByText('Scenarios are down.')).length).toBeGreaterThan(0);
  });

  it('says the saved scenarios are loading', async () => {
    mockApi(routes());
    const answer = fetch;
    let arrive = () => {};
    const late = new Promise<void>((done) => { arrive = done; });
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (url.includes('profit-scenarios')) await late;
      return answer(url, init);
    });
    renderPage(<ProfitCalculator title="Profit calculator" />, { session: admin, definition });
    expect(await screen.findByRole('button', { name: 'Calculate' })).toBeInTheDocument();
    expect(screen.queryByText('No scenario saved yet.')).not.toBeInTheDocument();
    arrive();
    expect(await screen.findByText('No scenario saved yet.')).toBeInTheDocument();
  });

  it('shows a server error', async () => {
    mockApi(routes({ [`POST ${FIN}/profit/calculate`]: { status: 422, body: { error: 'Check the highlighted fields.' } } }));
    renderPage(<ProfitCalculator title="Profit calculator" />, { session: admin, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Calculate' }));
    expect(await screen.findByText('Check the highlighted fields.')).toBeInTheDocument();
  });

  it('starts from the built-in deductions when the settings fail to load', async () => {
    mockApi(routes({ [`GET ${FIN}/settings`]: { status: 500, body: { error: 'Settings are down.' } } }));
    renderPage(<ProfitCalculator title="Profit calculator" />, { session: admin, definition });
    expect(await screen.findByLabelText('Tax (%)')).toHaveValue(18);
    await userEvent.click(screen.getByRole('button', { name: 'Add offering' }));
    expect(screen.getAllByLabelText('Tax (%)').map((x) => (x as HTMLInputElement).value)).toEqual(['18', '18']);
  });

  it('edits several offerings and their expenses, and totals them', async () => {
    const two = { batches: 2, collectionTotal: 58000, businessNet: 7187.86, partnerNet: 38043.68, supplierNet: 520, expenseTotal: 2000 };
    const api = mockApi(routes({ [`POST ${FIN}/profit/calculate`]: { results: [result, result], totals: two } }));
    renderPage(<ProfitCalculator title="Profit calculator" />, { session: admin, definition });
    await screen.findByLabelText('Tax (%)');
    await userEvent.click(screen.getByRole('button', { name: 'Add offering' }));
    expect(screen.getAllByLabelText('Tax (%)').map((x) => (x as HTMLInputElement).value)).toEqual(['12', '12']);
    const name = screen.getAllByLabelText('Name')[0]!;
    await userEvent.clear(name);
    await userEvent.type(name, 'Pottery');
    const first = screen.getByText('Pottery', { selector: '.MuiTypography-root' }).closest('.MuiPaper-root') as HTMLElement;
    await userEvent.click(within(first).getByRole('button', { name: 'Add expense' }));
    await userEvent.click(within(first).getByRole('button', { name: 'Add expense' }));
    await userEvent.type(within(first).getAllByLabelText('What')[0]!, 'Clay');
    await userEvent.type(within(first).getAllByLabelText('Amount')[1]!, '250');
    await userEvent.type(within(first).getAllByLabelText('Amount')[0]!, '5');
    await userEvent.clear(within(first).getAllByLabelText('Amount')[0]!);
    await userEvent.click(within(first).getAllByLabelText('Paid by')[1]!);
    await userEvent.click(await screen.findByRole('option', { name: 'The partner' }));
    await userEvent.click(within(first).getByRole('button', { name: 'Remove Clay' }));
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }));
    expect(await screen.findByText('Name the expense.')).toBeInTheDocument();
    await userEvent.type(within(first).getByLabelText('What'), 'Snacks');
    await userEvent.click(screen.getByRole('button', { name: 'Calculate' }));
    expect(await screen.findByText(/^All offerings, 2 batches: collected /)).toBeInTheDocument();
    const body = api.to(`POST ${FIN}/profit/calculate`)[0]?.body as { entries: Array<Record<string, unknown>> };
    expect(body.entries).toHaveLength(2);
    expect(body.entries[0]).toMatchObject({ label: 'Pottery', expenses: [{ key: 'Snacks', label: 'Snacks', amount: 250, borneBy: 'partner' }] });
    expect(body.entries[1]).toMatchObject({ label: 'Offering 2', expenses: [] });

    const second = screen.getByText('Offering 2', { selector: '.MuiTypography-root' }).closest('.MuiPaper-root') as HTMLElement;
    await userEvent.click(within(second).getByRole('button', { name: 'Remove Offering 2' }));
    expect(screen.getAllByLabelText('Name')).toHaveLength(1);
    expect(screen.queryByRole('table', { name: 'Results' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Remove/ })).toHaveLength(1);
  }, 30_000);
});
