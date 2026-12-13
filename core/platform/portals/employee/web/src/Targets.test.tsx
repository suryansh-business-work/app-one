import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { member, ME } from './fixtures.ts';
import { Targets } from './Targets.tsx';

const open = record({ title: 'Close 10 deals', employee: 'asha@acme.com', month: '2026-12', status: 'assigned', targetValue: 10 }, { id: 't1' });
const done = record({ title: 'Ship the app', employee: 'asha@acme.com', month: '2026-11', status: 'reviewed', completionPercent: 90, reviewNote: 'Great work' }, { id: 't2' });
const page = () => renderPage(<Targets title="Targets" />, { session: member });

describe('Targets', () => {
  it('says so when there are none', async () => {
    mockApi({ [`GET ${ME}/records/targets`]: { items: [] } });
    page();
    expect(await screen.findByText('HR has not set you any targets yet.')).toBeInTheDocument();
  });

  it('shows the review and lets only an open target be reported', async () => {
    mockApi({ [`GET ${ME}/records/targets`]: { items: [open, done] } });
    page();
    expect(await screen.findByText('1 target waiting for your report.')).toBeInTheDocument();
    expect(screen.getByText('Great work')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Report progress' })).toHaveLength(1);
  });

  it('checks the report and sends it', async () => {
    const api = mockApi({ [`GET ${ME}/records/targets`]: { items: [open] }, [`POST ${ME}/targets/t1/submit`]: { target: open } });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Report progress' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('How much is done (%)'), '120');
    await userEvent.type(within(dialog).getByLabelText('What you achieved'), 'ok');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send to HR' }));
    expect(await within(dialog).findByText('Completion must be between 0 and 100')).toBeInTheDocument();
    expect(within(dialog).getByText('Say what you achieved')).toBeInTheDocument();
    await userEvent.clear(within(dialog).getByLabelText('How much is done (%)'));
    await userEvent.type(within(dialog).getByLabelText('How much is done (%)'), '80');
    await userEvent.type(within(dialog).getByLabelText('Achieved value'), '8');
    await userEvent.type(within(dialog).getByLabelText('What you achieved'), ' and closed eight deals');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Send to HR' }));
    await screen.findByText('Close 10 deals · 2026-12');
    expect(api.to(`POST ${ME}/targets/t1/submit`)[0]?.body).toEqual({ selfPercent: 80, achievedValue: 8, selfComment: 'ok and closed eight deals' });
  });
});
