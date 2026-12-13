import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Deductions } from './Deductions.tsx';
import { admin, definition, FIN, member, settingsAnswer } from './fixtures.ts';

const cardOf = async (title: string) => (await screen.findByText(title)).closest('.MuiPaper-root') as HTMLElement;

describe('Deductions', () => {
  it('needs a GSTIN to turn GST on, and saves it in capitals', async () => {
    const api = mockApi({ [`GET ${FIN}/settings`]: settingsAnswer(), [`PUT ${FIN}/settings`]: settingsAnswer() });
    renderPage(<Deductions title="Default deductions" />, { session: admin, definition });
    const gst = await cardOf('GST');
    await userEvent.click(await within(gst).findByLabelText('Registered for GST'));
    await userEvent.click(within(gst).getByRole('button', { name: 'Save' }));
    expect(await within(gst).findByText('Enter the GSTIN to turn GST on.')).toBeInTheDocument();
    await userEvent.type(within(gst).getByLabelText('GSTIN'), '27aaaaa0000a1z5');
    await userEvent.click(within(gst).getByRole('button', { name: 'Save' }));
    expect(await within(gst).findByText('Saved.')).toBeInTheDocument();
    expect(api.to(`PUT ${FIN}/settings`)[0]?.body).toEqual({ gstRegistered: true, gstin: '27AAAAA0000A1Z5', gstPct: 18 });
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
    expect(await screen.findByLabelText('GST rate (%)')).toHaveValue(12);
    expect(screen.getByLabelText('GST rate (%)')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
  });
});
