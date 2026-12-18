import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Deductions } from './Deductions.tsx';
import { admin, definition, FIN, member, settingsAnswer } from './fixtures.ts';

const cardOf = async (title: string) => (await screen.findByText(title)).closest('.MuiPaper-root') as HTMLElement;

describe('Deductions', () => {
  it('needs a tax number to turn the tax on, and saves it in capitals', async () => {
    const api = mockApi({ [`GET ${FIN}/settings`]: settingsAnswer(), [`PUT ${FIN}/settings`]: settingsAnswer() });
    renderPage(<Deductions title="Default deductions" />, { session: admin, definition });
    const gst = await cardOf('Tax registration');
    await userEvent.click(await within(gst).findByLabelText('Registered for this tax'));
    await userEvent.click(within(gst).getByRole('button', { name: 'Save' }));
    expect(await within(gst).findByText('Enter the GST number to turn GST on.')).toBeInTheDocument();
    await userEvent.type(within(gst).getByLabelText('Tax number'), '27aaaaa0000a1z5');
    await userEvent.click(within(gst).getByRole('button', { name: 'Save' }));
    expect(await within(gst).findByText('Saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${FIN}/settings`)[0]?.body).toEqual({ taxName: 'GST', gstRegistered: true, gstin: '27AAAAA0000A1Z5', gstPct: 18 });
  });

  it('keeps each percentage within its limit', async () => {
    const api = mockApi({ [`GET ${FIN}/settings`]: settingsAnswer(), [`PUT ${FIN}/settings`]: settingsAnswer() });
    renderPage(<Deductions title="Default deductions" />, { session: admin, definition });
    const card = await cardOf('Deductions');
    const fee = await within(card).findByLabelText('Platform fee (%)');
    await userEvent.clear(fee);
    await userEvent.type(fee, '31');
    await userEvent.click(within(card).getByRole('button', { name: 'Save' }));
    expect(await within(card).findByText('Enter a percentage from 0 to 30.')).toBeInTheDocument();
    expect(api.to(`PUT ${FIN}/settings`)).toHaveLength(0);
  });

  it('shows members the values without saving', async () => {
    mockApi({ [`GET ${FIN}/settings`]: settingsAnswer({ gstPct: 12 }) });
    renderPage(<Deductions title="Default deductions" />, { session: member, definition });
    expect(await screen.findByLabelText('Tax rate (%)')).toHaveValue(12);
    expect(screen.getByLabelText('Tax rate (%)')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });

  it('saves an empty GSTIN as none, and shows the server refusing a field', async () => {
    const api = mockApi({ [`GET ${FIN}/settings`]: settingsAnswer(), [`PUT ${FIN}/settings`]: settingsAnswer() });
    renderPage(<Deductions title="Default deductions" />, { session: admin, definition });
    const gst = await cardOf('Tax registration');
    await userEvent.click(await within(gst).findByRole('button', { name: 'Save' }));
    expect(await within(gst).findByText('Saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${FIN}/settings`)[0]?.body).toEqual({ taxName: 'GST', gstRegistered: false, gstin: null, gstPct: 18 });
    api.set(`PUT ${FIN}/settings`, { status: 422, body: { error: 'Check the highlighted fields.', fields: { gstPct: 'GST is 5, 12, 18 or 28.' } } });
    await userEvent.click(within(gst).getByRole('button', { name: 'Save' }));
    expect(await within(gst).findByText('Check the highlighted fields.')).toBeInTheDocument();
    expect(within(gst).getByText('GST is 5, 12, 18 or 28.')).toBeInTheDocument();
    expect(within(gst).queryByText('Saved.')).not.toBeInTheDocument();
  });

  it('shows a failed save that names no field', async () => {
    mockApi({ [`GET ${FIN}/settings`]: settingsAnswer(), [`PUT ${FIN}/settings`]: { status: 500, body: { error: 'Settings could not be saved.' } } });
    renderPage(<Deductions title="Default deductions" />, { session: admin, definition });
    const card = await cardOf('Deductions');
    await userEvent.click(await within(card).findByRole('button', { name: 'Save' }));
    expect(await within(card).findByText('Settings could not be saved.')).toBeInTheDocument();
    expect(within(card).getByText('Up to 30%.')).toBeInTheDocument();
  });

  it('shows a failed load', async () => {
    mockApi({ [`GET ${FIN}/settings`]: { status: 500, body: { error: 'Settings are not answering.' } } });
    renderPage(<Deductions title="Default deductions" />, { session: admin, definition });
    expect(await screen.findAllByText('Settings are not answering.')).toHaveLength(2);
  });

  it('shows a save that never reached the server', async () => {
    mockApi({ [`GET ${FIN}/settings`]: settingsAnswer(), [`PUT ${FIN}/settings`]: () => { throw new TypeError('Failed to fetch'); } });
    renderPage(<Deductions title="Default deductions" />, { session: admin, definition });
    const card = await cardOf('Deductions');
    await userEvent.click(await within(card).findByRole('button', { name: 'Save' }));
    expect(await within(card).findByText('Failed to fetch')).toBeInTheDocument();
    expect(within(card).queryByText('Saved.')).not.toBeInTheDocument();
  });
});
