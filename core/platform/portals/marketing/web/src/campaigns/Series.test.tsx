import { formatDateTime } from '@dashapp/platform-ui';
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { API, definition, member, owner } from '../fixtures.ts';
import { choose } from '../planner/fixtures.ts';
import type { Series as Kept } from './api.ts';
import { Series } from './Series.tsx';

const S = `${API}/campaigns/c1/series`;
const NEXT = '2027-01-11T10:00:00Z';
const AT = '2027-01-04T10:00:00Z';
const onOpen = vi.fn();
beforeEach(() => { vi.clearAllMocks(); });
const kept = (values: Partial<Kept>): { series: Kept } => ({
  series: { campaign: 'c1', plan: { every: 1, unit: 'week', first: AT, until: '', newOnly: false }, next: NEXT, ended: '', by: 'boss@acme.com', runs: [], ...values },
});
const show = (session = owner) => renderPage(<Series campaign="c1" onOpen={onOpen} />, { definition, session });
const press = async (name: string, scope: HTMLElement = document.body) => userEvent.click(await within(scope).findByRole('button', { name }));

describe('A campaign that repeats', () => {
  it('starts after the server has checked the plan', async () => {
    const api = mockApi({ [`GET ${S}`]: { series: null }, [`POST ${S}`]: { status: 422, body: { error: 'Check the form', fields: { first: 'Pick a moment in the future' } } } });
    show();
    expect(await screen.findByText('It goes out once.')).toBeInTheDocument();
    await press('Repeat it');
    await press('Cancel', screen.getByRole('dialog'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await press('Repeat it');
    const dialog = screen.getByRole('dialog');
    await press('Start repeating', dialog);
    expect(await within(dialog).findByText('Pick the first time')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('Every'));
    await userEvent.type(within(dialog).getByLabelText('Every'), '2');
    await choose('Days, weeks or months', 'months', dialog);
    fireEvent.change(within(dialog).getByLabelText('First time'), { target: { value: '2027-01-04T10:00' } });
    fireEvent.change(within(dialog).getByLabelText('Until (optional)'), { target: { value: '2027-01-01T10:00' } });
    await press('Start repeating', dialog);
    expect(await within(dialog).findByText('It has to end after the first time')).toBeInTheDocument();
    expect(api.to(`POST ${S}`)).toHaveLength(0);
    fireEvent.change(within(dialog).getByLabelText('Until (optional)'), { target: { value: '2027-06-04T10:00' } });
    await userEvent.click(within(dialog).getByRole('switch', { name: 'Only people no earlier time reached' }));
    await press('Start repeating', dialog);
    expect(await within(dialog).findByText('Pick a moment in the future')).toBeInTheDocument();
    api.set(`POST ${S}`, kept({}));
    api.set(`GET ${S}`, kept({ plan: { every: 2, unit: 'month', first: AT, until: NEXT, newOnly: true } }));
    await press('Start repeating', dialog);
    expect(await screen.findByText(`Every 2 months, next ${formatDateTime(NEXT)}`)).toBeInTheDocument();
    expect(screen.getByText(`Until ${formatDateTime(NEXT)}`)).toBeInTheDocument();
    expect(screen.getByText('Only people no earlier time reached.')).toBeInTheDocument();
    expect(api.to(`POST ${S}`)[1]?.body).toEqual({ every: 2, unit: 'month', first: new Date('2027-01-04T10:00').toISOString(), until: new Date('2027-06-04T10:00').toISOString(), newOnly: false });
    await press('Change');
    expect(within(await screen.findByRole('dialog')).getByLabelText('Every')).toHaveValue(2);
  });

  it('shows what each time did, and stops after asking', async () => {
    const runs = [{ at: AT, campaign: 'c9', note: 'Goes to 4 people', ok: true }, { at: NEXT, campaign: '', note: 'Pick the audience', ok: false }];
    const api = mockApi({ [`GET ${S}`]: kept({ runs }), [`POST ${S}/stop`]: {} });
    show();
    expect(await screen.findByText(`Every week, next ${formatDateTime(NEXT)}`)).toBeInTheDocument();
    expect(screen.getByText(`${formatDateTime(NEXT)}: Pick the audience`)).toBeInTheDocument();
    await press(`Open the campaign of ${formatDateTime(AT)}`);
    expect(onOpen).toHaveBeenCalledWith('c9');
    await press('Stop repeating');
    await press('Cancel', await screen.findByRole('dialog'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.to(`POST ${S}/stop`)).toHaveLength(0);
    await press('Stop repeating');
    api.set(`GET ${S}`, kept({ next: null, ended: 'Stopped by hand' }));
    await press('Stop repeating', await screen.findByRole('dialog'));
    expect(await screen.findByText('It no longer repeats: Stopped by hand')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Repeat it' })).toBeInTheDocument();
  });

  it('leads from one time of a series to the campaign it repeats', async () => {
    mockApi({ [`GET ${S}`]: kept({ campaign: 'c0', runs: [{ at: AT, campaign: 'c1', note: 'Goes to 4 people', ok: true }] }) });
    show();
    await press('This is one time of a series. Open the campaign it repeats');
    expect(onOpen).toHaveBeenCalledWith('c0');
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('is read-only for a member, and says when it cannot load', async () => {
    const api = mockApi({ [`GET ${S}`]: kept({}) });
    const view = show(member);
    expect(await screen.findByText(/^Every week, next /)).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    view.unmount();
    api.set(`GET ${S}`, { status: 500, body: { error: 'Away' } });
    show(member);
    expect(await screen.findByText('Away')).toBeInTheDocument();
  });
});
