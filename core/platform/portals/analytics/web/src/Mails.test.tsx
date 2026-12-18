import { mockApi, record } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { API, M, emptyPage, member, show } from './fixtures.ts';
import { Mails, offsetLabel, scheduleSchema } from './Mails.tsx';
import { viewerOffset } from './Period.tsx';

const olga = record({ name: 'Olga', email: 'olga@acme.com', pages: ['revenue', 'costs'], frequency: 'daily', days: '7', active: true }, { id: 's1' });
const settings = { enabled: true, time: '09:00', weekday: 1, offset: 330 };

describe('schedule', () => {
  it('writes offsets and checks the form', () => {
    expect(offsetLabel(330)).toBe('UTC+05:30');
    expect(offsetLabel(-240)).toBe('UTC-04:00');
    expect(scheduleSchema.safeParse({ ...settings, time: '24:00' }).success).toBe(false);
    expect(scheduleSchema.safeParse({ ...settings, weekday: 7 }).success).toBe(false);
    expect(scheduleSchema.safeParse(settings).success).toBe(true);
  });
});

describe('Mails', () => {
  it('checks the send time and saves the schedule', async () => {
    const api = mockApi({
      [`GET ${API}/mail-settings`]: settings,
      [`PUT ${API}/mail-settings`]: settings,
      [`GET ${M}/mail-subscribers`]: emptyPage,
      [`GET ${API}/mail-state`]: {},
    });
    show(<Mails title="Analytics mails" />);
    const time = await screen.findByLabelText('Send at');
    await userEvent.clear(time);
    await userEvent.type(time, '9am');
    await userEvent.click(screen.getByRole('button', { name: 'Save schedule' }));
    expect(screen.getByText('Use a time like 09:00')).toBeInTheDocument();
    expect(api.to(`PUT ${API}/mail-settings`)).toHaveLength(0);
    await userEvent.clear(time);
    await userEvent.type(time, '18:30');
    await userEvent.click(screen.getByRole('button', { name: 'Save schedule' }));
    expect(await screen.findByText('Saved. Mails go out on this schedule.')).toBeInTheDocument();
    expect(api.to(`PUT ${API}/mail-settings`)[0]?.body).toEqual({ ...settings, time: '18:30' });
    expect(screen.getByText('Nobody is subscribed yet. Add a subscriber below.')).toBeInTheDocument();
  });

  it('sends a subscriber their report now', async () => {
    const api = mockApi({
      [`GET ${API}/mail-settings`]: settings,
      [`GET ${M}/mail-subscribers`]: { ...emptyPage, items: [olga], total: 1 },
      [`GET ${API}/mail-state`]: { s1: { status: 'sent', error: null, lastSentAt: null, nextAt: '2026-12-20T09:00:00Z' } },
      [`POST ${API}/mail-subscribers/s1/send`]: { delivery: 'd1' },
    });
    show(<Mails title="Analytics mails" />);
    expect(await screen.findByText('revenue, costs')).toBeInTheDocument();
    expect(screen.getByText('Daily, last 7 days')).toBeInTheDocument();
    expect(await screen.findByText('Sent')).toBeInTheDocument();
    expect(screen.getByText(/20/, { selector: 'td' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(await screen.findByText('A report to olga@acme.com is queued in Deliveries.')).toBeInTheDocument();
    expect(api.to(`POST ${API}/mail-subscribers/s1/send`)).toHaveLength(1);
  });

  it('shows members the schedule without letting them change it', async () => {
    mockApi({ [`GET ${API}/mail-settings`]: settings, [`GET ${M}/mail-subscribers`]: { ...emptyPage, items: [olga], total: 1 }, [`GET ${API}/mail-state`]: {} });
    show(<Mails title="Analytics mails" />, member);
    expect(await screen.findByLabelText('Send at')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save schedule' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send now' })).not.toBeInTheDocument();
  });

  it('starts an unset schedule in the viewer time zone, and saves it off with a new day and zone', async () => {
    const answers: unknown[] = [
      { status: 422, body: { error: 'Check the highlighted fields.', fields: { time: 'Pick a time on the quarter hour' } } },
      () => { throw new TypeError('Network down'); },
      { enabled: false, time: '09:00', weekday: 5, offset: -210 },
    ];
    const api = mockApi({
      [`GET ${API}/mail-settings`]: { enabled: false, time: '09:00', weekday: 1, offset: 0 },
      [`PUT ${API}/mail-settings`]: () => {
        const next = answers.shift();
        return typeof next === 'function' ? (next as () => unknown)() : next;
      },
      [`GET ${M}/mail-subscribers`]: emptyPage,
      [`GET ${API}/mail-state`]: {},
    });
    show(<Mails title="Analytics mails" />);
    expect(await screen.findByRole('combobox', { name: 'Time zone' })).toHaveTextContent(offsetLabel(viewerOffset()));
    const toggle = screen.getByLabelText('Send scheduled mails');
    await userEvent.click(toggle);
    expect(toggle).toBeChecked();
    await userEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    await userEvent.click(screen.getByRole('combobox', { name: 'Weekly mails go on' }));
    await userEvent.click(screen.getByRole('option', { name: 'Friday' }));
    await userEvent.click(screen.getByRole('combobox', { name: 'Time zone' }));
    await userEvent.click(screen.getByRole('option', { name: 'UTC-03:30' }));
    const save = screen.getByRole('button', { name: 'Save schedule' });
    await userEvent.click(save);
    expect(await screen.findByText('Pick a time on the quarter hour')).toBeInTheDocument();
    expect(screen.getByText('Check the highlighted fields.')).toBeInTheDocument();
    await userEvent.click(save);
    expect(await screen.findByText('Network down')).toBeInTheDocument();
    await userEvent.click(save);
    expect(await screen.findByText('Saved. Scheduled mails are off.')).toBeInTheDocument();
    expect(api.to(`PUT ${API}/mail-settings`).at(-1)?.body).toEqual({ enabled: false, time: '09:00', weekday: 5, offset: -210 });
  });

  it('fills in what a subscriber leaves out, and says when a send fails', async () => {
    mockApi({
      [`GET ${API}/mail-settings`]: settings,
      [`GET ${M}/mail-subscribers`]: { ...emptyPage, items: [record({ active: false }, { id: 's2' })], total: 1 },
      [`GET ${API}/mail-state`]: {},
      [`POST ${API}/mail-subscribers/s2/send`]: { status: 500, body: { error: 'The mailer is down' } },
    });
    show(<Mails title="Analytics mails" />);
    expect(await screen.findByText('Weekly, last 7 days (paused)')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send now' }));
    expect(await screen.findByText('The mailer is down')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('The mailer is down')).not.toBeInTheDocument();
  });
});
