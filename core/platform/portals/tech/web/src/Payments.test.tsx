import { mockApi, renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { PaymentSettings } from './api.ts';
import { definition, owner, TECH } from './fixtures.ts';
import { Payments } from './Payments.tsx';

const root = sessionAs('tech', 'member', 'root@dashapp.cloud', true);
const URL = 'https://client.dashapp.cloud/api/client/razorpay/webhook';
const empty: PaymentSettings = {
  configured: true, provider: 'razorpay', enabled: false, keyId: '', mode: 'test', keySecretSet: false, webhookSecretSet: false,
  keySecretHint: null, webhookUrl: URL, updatedAt: null, updatedBy: null, version: null,
};
const set: PaymentSettings = {
  ...empty, enabled: true, keyId: 'rzp_live_abc', mode: 'live', keySecretSet: true, webhookSecretSet: true, keySecretHint: 'ab…yz',
  updatedAt: '2026-12-13T05:00:00Z', updatedBy: 'root@dashapp.cloud', version: 2,
};

describe('Payments', () => {
  it('is not for organization owners, and asks nothing of the server', () => {
    const api = mockApi({});
    renderPage(<Payments title="Payments" />, { session: owner, definition });
    expect(screen.getByText('Only dashapp platform admins can change how clients pay.')).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });

  it('sets up Razorpay the first time and sends the secrets once', async () => {
    let saved = false;
    const api = mockApi({
      [`GET ${TECH}/payments`]: () => (saved ? set : empty),
      [`PUT ${TECH}/payments`]: () => {
        saved = true;
        return set;
      },
    });
    renderPage(<Payments title="Payments" />, { session: root, definition });
    expect(await screen.findByText('Online payment is off')).toBeInTheDocument();
    expect(screen.getByLabelText('Webhook URL')).toHaveTextContent(URL);
    expect(screen.getByText('No key secret')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Key Id'), ' rzp_live_abc ');
    await userEvent.type(screen.getByLabelText('Key Secret'), 'secret-1');
    await userEvent.type(screen.getByLabelText('Webhook secret'), 'hook-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Clients can pay online', { selector: '.MuiChip-label' })).toBeInTheDocument();
    expect(api.to(`PUT ${TECH}/payments`)[0]?.body).toEqual({ keyId: 'rzp_live_abc', enabled: true, keySecret: 'secret-1', webhookSecret: 'hook-1' });
    expect(screen.getByText('Live mode')).toBeInTheDocument();
    expect(screen.getByText('Key secret set (ab…yz)')).toBeInTheDocument();
    expect(screen.getByText(/by root@dashapp.cloud/)).toBeInTheDocument();
    expect(screen.queryByText('secret-1')).not.toBeInTheDocument();
  });

  it('keeps the stored secrets when they are left empty, and can switch payments off', async () => {
    const api = mockApi({ [`GET ${TECH}/payments`]: set, [`PUT ${TECH}/payments`]: { ...set, enabled: false } });
    renderPage(<Payments title="Payments" />, { session: root, definition });
    expect(await screen.findByDisplayValue('rzp_live_abc')).toBeInTheDocument();
    expect(screen.getAllByText('Set. Leave empty to keep it.')).toHaveLength(2);
    await userEvent.click(screen.getByRole('switch', { name: 'Clients can pay online' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Saved. Clients see the change within a minute.')).toBeInTheDocument();
    expect(api.to(`PUT ${TECH}/payments`)[0]?.body).toEqual({ keyId: 'rzp_live_abc', enabled: false });
  });
});

describe('Payments: every state', () => {
  it('checks the form, then shows the field errors the server gives', async () => {
    const api = mockApi({
      [`GET ${TECH}/payments`]: empty,
      [`PUT ${TECH}/payments`]: { status: 422, body: { error: 'Check the form', fields: { keyId: 'Paste the Key Id from Razorpay.' } } },
    });
    renderPage(<Payments title="Payments" />, { session: root, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }));
    for (const text of [/^Paste the Key Id from Razorpay →/, /^Paste the Key Secret shown/, /^Set a webhook secret in Razorpay/]) expect(await screen.findByText(text)).toBeInTheDocument();
    expect(api.to(`PUT ${TECH}/payments`)).toHaveLength(0);
    await userEvent.type(screen.getByLabelText('Key Id'), 'rzp_test_1');
    await userEvent.type(screen.getByLabelText('Key Secret'), 'secret-1');
    await userEvent.type(screen.getByLabelText('Webhook secret'), 'hook-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Paste the Key Id from Razorpay.')).toBeInTheDocument();
    expect(screen.getByText('Check the form')).toBeInTheDocument();
  });

  it('shows a plain failure without field errors', async () => {
    mockApi({ [`GET ${TECH}/payments`]: set, [`PUT ${TECH}/payments`]: { status: 503, body: { error: 'PAYMENTS_KEY is not set.' } } });
    renderPage(<Payments title="Payments" />, { session: root, definition });
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }));
    expect(await screen.findByText('PAYMENTS_KEY is not set.')).toBeInTheDocument();
  });

  it('warns and locks the form when the server has no payments key', async () => {
    mockApi({ [`GET ${TECH}/payments`]: { ...empty, configured: false } });
    renderPage(<Payments title="Payments" />, { session: root, definition });
    expect(await screen.findByText(/PAYMENTS_KEY is not set on the server yet/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('shows a test-mode key, an unnamed change, and a failed load', async () => {
    mockApi({ [`GET ${TECH}/payments`]: { ...set, mode: 'test', keyId: 'rzp_test_1', keySecretHint: null, webhookSecretSet: false, updatedBy: null } });
    const { unmount } = renderPage(<Payments title="Payments" />, { session: root, definition });
    expect(await screen.findByText('Test mode')).toBeInTheDocument();
    expect(screen.getByText('Key secret set')).toBeInTheDocument();
    expect(screen.getByText('No webhook secret')).toBeInTheDocument();
    expect(screen.getByText(/^Last changed/)).not.toHaveTextContent(' by ');
    unmount();
    mockApi({ [`GET ${TECH}/payments`]: { status: 500, body: { error: 'Database down.' } } });
    renderPage(<Payments title="Payments" />, { session: root, definition });
    expect(await screen.findByText('Database down.')).toBeInTheDocument();
  });
});
