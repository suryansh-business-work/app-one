import type { PortalDefinition } from '@dashapp/platform-ui';
import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import portal from '../../portal.json';
import { openLogId, str, tone } from './api.ts';
import { custom } from './custom.tsx';
import { ErrorLogs, LogsExplorer } from './Explorer.tsx';
import { MessageLogs, PaymentLogs } from './MessageLogs.tsx';
import { changeText, Monitoring } from './Monitoring.tsx';

const definition = portal as PortalDefinition;
const PATH = '/api/o/acme/monitoring';
const figures = {
  days: 7, from: '2026-12-06', to: '2026-12-12',
  telemetry: {
    total: 12, byLevel: { error: 4, warn: 3, info: 5 }, productionErrors: 3,
    perDay: [{ day: '2026-12-12', error: 4, warn: 3, info: 5, debug: 0 }],
    topErrors: [{ summary: 'Checkout / Pay', errorName: 'TypeError', page: 'Checkout', count: 4, lastSeen: '2026-12-12T09:00:00Z', id: 'log1' }],
    errors: { current: 4, previous: 2, ratio: 1 },
  },
  messages: [{ channel: 'whatsapp', total: 4, sent: 4, delivered: 3, failed: 1, rate: 0.75 }],
  payments: { total: 3, captured: 2, capturedAmount: 1500, failed: 1, refunded: 0, successRate: 0.6667 },
  blocked: { enforced: 5, monitored: 2, topRules: [{ name: 'login-burst', count: 5 }] },
  events: { total: 9, bySource: [{ name: 'crm', count: 6 }] },
  alerts: [{ id: 'a1', name: 'Payment failures', pattern: 'finance.#', severity: 'critical', matched: 2 }],
};

describe('Monitoring', () => {
  it('shows the period across every log', async () => {
    const api = mockApi({ [`GET ${PATH}`]: figures });
    renderPage(<Monitoring title="Monitoring" />, { definition });
    expect(await screen.findByText('Up 100% on the period before')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Logs per day' })).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Errors seen most' })).toHaveTextContent('TypeError');
    expect(screen.getByRole('table', { name: 'Messages per channel' })).toHaveTextContent('WhatsApp');
    expect(screen.getByRole('table', { name: 'Messages per channel' })).toHaveTextContent('75%');
    expect(screen.getByText('5 refused, 2 only watched')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Blocking rules' })).toHaveTextContent('login-burst');
    expect(screen.getByRole('table', { name: 'Events by portal' })).toHaveTextContent('crm');
    expect(screen.getByRole('table', { name: 'Alert rules' })).toHaveTextContent('finance.#');
    expect(api.to(`GET ${PATH}`)[0]?.query.get('days')).toBe('7');
    await userEvent.click(screen.getByRole('combobox', { name: 'Period' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Last 30 days' }));
    expect(api.to(`GET ${PATH}`).at(-1)?.query.get('days')).toBe('30');
  });

  it('says when there is nothing, and when the figures fail', async () => {
    const empty = {
      ...figures,
      telemetry: { ...figures.telemetry, total: 0, byLevel: {}, productionErrors: 0, perDay: [], topErrors: [], errors: { current: 0, previous: 0, ratio: null } },
      messages: [], blocked: { enforced: 0, monitored: 0, topRules: [] }, events: { total: 0, bySource: [] }, alerts: [],
    };
    const api = mockApi({ [`GET ${PATH}`]: empty });
    const view = renderPage(<Monitoring title="Monitoring" />, { definition });
    expect(await screen.findByText('No errors in this period.')).toBeInTheDocument();
    expect(screen.getByText('No messages in this period.')).toBeInTheDocument();
    expect(screen.getByText('No alert rules are on.')).toBeInTheDocument();
    view.unmount();
    api.set(`GET ${PATH}`, { status: 500, body: { error: 'The figures could not be read.' } });
    renderPage(<Monitoring title="Monitoring" />, { definition });
    expect(await screen.findByText('The figures could not be read.')).toBeInTheDocument();
  });

  it('falls back for unnamed errors, unknown channels, missing rates and each severity', async () => {
    const odd = {
      ...figures,
      telemetry: {
        ...figures.telemetry, byLevel: { error: 1 },
        topErrors: [{ ...figures.telemetry.topErrors[0]!, errorName: '', summary: 'Home / Nav' }],
      },
      messages: [{ channel: 'push', total: 1, sent: 1, delivered: 0, failed: 0, rate: null }],
      payments: { ...figures.payments, successRate: null },
      alerts: [
        { id: 'a2', name: 'Slow pages', pattern: 'web.#', severity: 'warning', matched: 1 },
        { id: 'a3', name: 'Sign-ins', pattern: 'auth.#', severity: 'info', matched: 0 },
      ],
    };
    mockApi({ [`GET ${PATH}`]: odd });
    renderPage(<Monitoring title="Monitoring" />, { definition });
    const errors = await screen.findByRole('table', { name: 'Errors seen most' });
    expect(errors).toHaveTextContent('Home / Nav');
    const channels = screen.getByRole('table', { name: 'Messages per channel' });
    expect(channels).toHaveTextContent('push');
    expect(channels).toHaveTextContent('—');
    expect(screen.getByText('Warnings').parentElement).toHaveTextContent('0');
    const alerts = screen.getByRole('table', { name: 'Alert rules' });
    expect(alerts).toHaveTextContent('warning');
    expect(alerts).toHaveTextContent('info');
  });

  it('words the change in errors', () => {
    expect(changeText(0, 0)).toBe('None this period or the one before');
    expect(changeText(3, 0)).toBe('None in the period before');
    expect(changeText(2, 2)).toBe('The same as the period before');
    expect(changeText(1, 4)).toBe('Down 75% on the period before');
  });
});

describe('Message and payment logs', () => {
  it('lists messages by channel and filters them by status', async () => {
    const sent = record({ summary: 'OTP to +91 98…10', channel: 'otp', status: 'failed', recipient: '+91 98…10', provider: 'sms-gateway' }, { id: 'm1' });
    const api = mockApi({ 'GET /api/o/acme/m/message-logs': { items: [sent], total: 1, page: 1, pageSize: 25 } });
    renderPage(<MessageLogs title="Message logs" />, { definition });
    expect(await screen.findByText('OTP to +91 98…10')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'WhatsApp' }));
    expect(api.to('GET /api/o/acme/m/message-logs').at(-1)?.query.get('f.channel')).toBe('whatsapp');
    await userEvent.click(screen.getByRole('combobox', { name: 'Status' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Bounced' }));
    expect(api.to('GET /api/o/acme/m/message-logs').at(-1)?.query.get('f.status')).toBe('bounced');
  });

  it('lists payments by status', async () => {
    const paid = record({ summary: 'INV-7', status: 'captured', amount: 1500, reference: 'pay_1' }, { id: 'p1' });
    const api = mockApi({ 'GET /api/o/acme/m/payment-logs': { items: [paid], total: 1, page: 1, pageSize: 25 } });
    renderPage(<PaymentLogs title="Payment logs" />, { definition });
    expect(await screen.findByText('INV-7')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Refunded' }));
    expect(api.to('GET /api/o/acme/m/payment-logs').at(-1)?.query.get('f.status')).toBe('refunded');
  });

  it('colours each value', () => {
    expect(tone('level', 'error')).toBe('bad');
    expect(tone('environment', 'staging')).toBe('warn');
    expect(tone('status', 'delivered')).toBe('good');
    expect(tone('mode', 'enforce')).toBe('bad');
    expect(tone('mode', 'monitor')).toBe('warn');
    expect(tone('status', 'unknown')).toBeUndefined();
    expect(tone('platform', 'web')).toBeUndefined();
  });

  it('reads text values and the open log from the address', () => {
    expect(str('a')).toBe('a');
    expect(str(3)).toBe('');
    expect(openLogId('?log=L-1')).toBe('L-1');
    expect(openLogId('')).toBeNull();
  });

  it('gives each custom section its page', () => {
    expect(custom).toEqual({ explorer: LogsExplorer, 'error-logs': ErrorLogs, monitoring: Monitoring, 'message-logs': MessageLogs, 'payment-logs': PaymentLogs });
  });
});
