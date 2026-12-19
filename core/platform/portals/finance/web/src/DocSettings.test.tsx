import { checkForm, mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DocSettings, draftOf, settingsOf, settingsSchema } from './DocSettings.tsx';
import { admin, definition, docAnswer, FIN, member, paper, toast } from './fixtures.ts';

const D = `${FIN}/doc-settings`;
const routes = (over: Record<string, unknown> = {}) => ({ [`GET ${D}`]: docAnswer, [`POST ${D}/preview`]: { paper: paper() }, ...over });
const page = (session = admin) => renderPage(<DocSettings title="Invoice settings" />, { session, definition });
const put = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });
const fill = (label: string, value: string) => put(screen.getByLabelText(label), value);

describe('Invoice settings', () => {
  it('reads the lists written as text, and says what is mistyped', () => {
    const d = draftOf(docAnswer.settings, ['invoice', 'receipt']);
    expect(d.taxRates[0]!.parts).toBe('CGST 9, SGST 9');
    const good = settingsOf(checkForm(settingsSchema, d).value as Parameters<typeof settingsOf>[0]);
    expect(good).toMatchObject({ ...docAnswer.settings, templates: { invoice: {}, receipt: {} } });
    const wrong = checkForm(settingsSchema, { ...d, reminderDays: 'soon', taxRates: [{ id: '', name: 'X', pct: '5', parts: 'CGST' }] });
    expect(checkForm(settingsSchema, { ...d, remindersOn: true, reminderDays: '' }).errors).toEqual({ reminderDays: 'Say on which days to remind.' });
    expect(wrong.errors).toEqual({ reminderDays: 'Write whole days with commas between, like -3, 1, 7.', 'taxRates.0.parts': 'Write each part with its percentage, like CGST 9, SGST 9.' });
  });

  it('shows a live sample and saves over the version it read', async () => {
    const api = mockApi(routes({ [`PUT ${D}`]: { status: 422, body: { error: 'Check the highlighted fields.', fields: { invoicePrefix: 'Use 1 to 12 letters, digits or dashes (INV).', 'templates.receipt.heading': 'At most 60 characters.' } } } }));
    page();
    expect(await screen.findByRole('article', { name: 'TAX INVOICE INV/2627/0001' })).toBeInTheDocument();
    fill('Business name', 'Acme Studio');
    fill('Invoice prefix', 'AC');
    fill('Days to pay', '30');
    fill('Remind on these days', 'soon');
    await userEvent.click(screen.getByLabelText('Remind customers of unpaid invoices'));
    await userEvent.click(screen.getByLabelText('Start again from 1'));
    await userEvent.click(await screen.findByRole('option', { name: 'Every January' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText(/Write whole days/)).toBeInTheDocument();
    expect(api.to(`PUT ${D}`)).toHaveLength(0);
    fill('Remind on these days', '-2, 5');
    await userEvent.click(screen.getByRole('button', { name: 'Add tax rate' }));
    put(screen.getAllByLabelText('Name')[1]!, 'VAT');
    put(screen.getAllByLabelText('Rate (%)')[1]!, '20');
    put(screen.getAllByLabelText('Parts')[1]!, 'A 12, B 8');
    await userEvent.click(screen.getByLabelText('Document'));
    await userEvent.click(await screen.findByRole('option', { name: 'Payment receipt' }));
    fill('Heading', 'Paid');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('At most 60 characters.')).toBeInTheDocument();
    expect(screen.getByText(/Use 1 to 12 letters/)).toBeInTheDocument();
    expect(screen.getByText('Check the highlighted fields.')).toBeInTheDocument();
    await waitFor(() => expect(api.to(`POST ${D}/preview`).at(-1)?.body).toMatchObject({ kind: 'receipt' }));
    api.set(`PUT ${D}`, { ...docAnswer, version: 4 });
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await toast('Saved. New documents use these settings.');
    expect(api.to(`PUT ${D}`).at(-1)?.body).toMatchObject({
      version: 3, settings: {
        businessName: 'Acme Studio', invoicePrefix: 'AC', paymentTermsDays: 30, yearStartMonth: 1, remindersOn: true, reminderDays: [-2, 5],
        taxRates: [{ id: 'r1' }, { id: '', name: 'VAT', pct: 20, parts: [{ name: 'A', pct: 12 }, { name: 'B', pct: 8 }] }], templates: { receipt: { heading: 'Paid' } },
      },
    });
    expect(api.to(`GET ${D}`)).toHaveLength(2);
  });

  it('loads the newest settings when someone else saved first, and shows a lost connection', async () => {
    const api = mockApi(routes({ [`PUT ${D}`]: () => { throw new TypeError('Failed to fetch'); }, [`POST ${D}/preview`]: { status: 500, body: { error: 'No sample just now.' } } }));
    page();
    expect(await screen.findByText('No sample just now.')).toBeInTheDocument();
    const asked = api.to(`POST ${D}/preview`).length;
    fill('Remind on these days', 'soon');
    await new Promise((done) => { setTimeout(done, 700); });
    expect(api.to(`POST ${D}/preview`)).toHaveLength(asked);
    fill('Remind on these days', '3');
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText('Failed to fetch')).toBeInTheDocument();
    api.set(`PUT ${D}`, { status: 409, body: { error: 'Someone else saved this first.', current: {} } });
    await userEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    expect(await screen.findByText(/Someone else saved these settings/)).toBeInTheDocument();
    api.set(`GET ${D}`, { ...docAnswer, version: 9, settings: { ...docAnswer.settings, businessName: 'Newer' } });
    await userEvent.click(screen.getByRole('button', { name: 'Load the newest' }));
    await waitFor(() => expect(screen.getByLabelText('Business name')).toHaveValue('Newer'));
    expect(screen.queryByText(/Someone else saved these settings/)).not.toBeInTheDocument();
  });

  it.each([200, 500])('drops a sample that answers (%i) after the page is closed', async (status) => {
    const view = { unmount: () => {} };
    const api = mockApi(routes({ [`POST ${D}/preview`]: () => { queueMicrotask(() => view.unmount()); return { status, body: { paper: paper() } }; } }));
    view.unmount = page().unmount;
    await waitFor(() => expect(api.to(`POST ${D}/preview`)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText('Sample')).not.toBeInTheDocument());
  });

  it('is read-only for members, and shows a failed load', async () => {
    const api = mockApi(routes());
    const first = page(member);
    expect(await screen.findByLabelText('Business name')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save settings' })).not.toBeInTheDocument();
    first.unmount();
    api.set(`GET ${D}`, { status: 500, body: { error: 'Settings are not answering.' } });
    page();
    expect(await screen.findByText('Settings are not answering.')).toBeInTheDocument();
  });
});
