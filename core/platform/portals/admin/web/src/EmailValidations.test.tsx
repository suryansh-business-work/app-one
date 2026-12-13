import { mockApi, record, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { EmailStats } from './api.ts';
import { checksOf, EmailValidations, percent } from './EmailValidations.tsx';
import { ADMIN, M, member, owner } from './fixtures.ts';

const good = record(
  { email: 'asha@acme.com', verdict: 'valid', status: 'verified', validSyntax: true, acceptsMail: true, smtpConnected: true, deliverable: true, portal: 'crm', checkedBy: 'owner@acme.com' },
  { id: 'e1' },
);
const typo = record({ email: 'ravi@gmial.com', verdict: 'invalid', status: 'invalid', validSyntax: true, acceptsMail: false, suggestion: 'ravi@gmail.com' }, { id: 'e2' });
const stats: EmailStats = {
  from: '2026-12-06', to: '2026-12-12', total: 4,
  verdicts: { valid: 2, risky: 1, invalid: 1 },
  days: ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'],
  trend: { valid: [0, 0, 0, 0, 1, 0, 1], risky: [0, 0, 0, 0, 0, 0, 1], invalid: [0, 0, 0, 0, 0, 0, 1] },
  portals: [{ portal: 'crm', valid: 2, risky: 1, invalid: 1, total: 4 }],
  failing: [{ key: 'syntax', count: 1 }, { key: 'mailbox-exists', count: 1 }],
};
const empty: EmailStats = { ...stats, total: 0, verdicts: { valid: 0, risky: 0, invalid: 0 }, portals: [], failing: [] };
const pageOf = (items: unknown[]) => ({ items, total: items.length, page: 1, pageSize: 25 });
const page = (session = owner) => renderPage(<EmailValidations title="Email validations" />, { session });

describe('Email validations', () => {
  it('works out which tests ran', () => {
    expect(checksOf(good.values).every((c) => c.passed === true)).toBe(true);
    const t = checksOf(typo.values);
    expect(t.find((c) => c.key === 'mail-server')?.passed).toBe(false);
    expect(t.find((c) => c.key === 'mailbox-exists')?.passed).toBeNull();
    expect(t.find((c) => c.key === 'not-disposable')?.passed).toBe(true);
    expect(checksOf({ validSyntax: false }).filter((c) => c.passed === null)).toHaveLength(8);
    expect(percent(1, 3)).toBe(33);
    expect(percent(0, 0)).toBe(0);
  });

  it('shows the dashboard and changes the period', async () => {
    const api = mockApi({ [`GET ${ADMIN}/email-validations/stats`]: stats });
    page();
    expect(await screen.findByText('Checks')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Checks per day from 2026-12-06 to 2026-12-12' })).toBeInTheDocument();
    expect(screen.getByText('Valid syntax')).toBeInTheDocument();
    expect(api.calls[0]?.query.get('days')).toBe('30');
    await userEvent.click(screen.getByLabelText('Period'));
    await userEvent.click(await screen.findByRole('option', { name: 'Last 7 days' }));
    expect(api.to(`GET ${ADMIN}/email-validations/stats`).at(-1)?.query.get('days')).toBe('7');
  });

  it('says when a period has no checks, and shows a failed load', async () => {
    mockApi({ [`GET ${ADMIN}/email-validations/stats`]: empty });
    const { unmount } = page();
    expect(await screen.findByText('No checks in this period.')).toBeInTheDocument();
    unmount();
    mockApi({ [`GET ${ADMIN}/email-validations/stats`]: { status: 500, body: { error: 'Stats are down' } } });
    page();
    expect(await screen.findByText('Stats are down')).toBeInTheDocument();
  });

  it('reads the log, filters it and opens a check', async () => {
    const api = mockApi({
      [`GET ${ADMIN}/email-validations/stats`]: stats,
      [`GET ${M}/email-validations`]: (c: { query: URLSearchParams }) => pageOf(c.query.get('f.verdict') === 'invalid' ? [typo] : [good, typo]),
    });
    page(member);
    expect(screen.queryByRole('button', { name: 'Check an email' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Log' }));
    expect(await screen.findByRole('button', { name: 'asha@acme.com' })).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Verdict'));
    await userEvent.click(await screen.findByRole('option', { name: 'Invalid' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'asha@acme.com' })).not.toBeInTheDocument());
    expect(api.to(`GET ${M}/email-validations`).at(-1)?.query.get('f.verdict')).toBe('invalid');
    await userEvent.click(screen.getByRole('button', { name: 'ravi@gmial.com' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Did you mean ravi@gmail.com?')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Not run').length).toBeGreaterThan(0);
    expect(within(dialog).queryByRole('button', { name: 'Check again' })).not.toBeInTheDocument();
  });

  it('checks the address before asking the server', async () => {
    const api = mockApi({
      [`GET ${ADMIN}/email-validations/stats`]: stats,
      [`POST ${ADMIN}/email-validations`]: { record: good, checks: checksOf(good.values) },
    });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Check an email' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check' }));
    expect(await within(dialog).findByText('Enter an email address')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Email'), 'not-an-email');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check' }));
    expect(await within(dialog).findByText('Enter a valid email address')).toBeInTheDocument();
    expect(api.to(`POST ${ADMIN}/email-validations`)).toHaveLength(0);
    await userEvent.clear(within(dialog).getByLabelText('Email'));
    await userEvent.type(within(dialog).getByLabelText('Email'), ' asha@acme.com ');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check' }));
    const result = await screen.findByRole('dialog', { name: 'asha@acme.com' });
    expect(within(result).getAllByText('Passed')).toHaveLength(9);
    expect(api.to(`POST ${ADMIN}/email-validations`)[0]?.body).toEqual({ email: 'asha@acme.com' });
  });

  it('checks a logged address again', async () => {
    const api = mockApi({
      [`GET ${ADMIN}/email-validations/stats`]: stats,
      [`GET ${M}/email-validations`]: pageOf([typo]),
      [`POST ${ADMIN}/email-validations/e2/revalidate`]: { record: { ...typo, id: 'e3' }, checks: checksOf(typo.values) },
    });
    page();
    await userEvent.click(screen.getByRole('button', { name: 'Log' }));
    await userEvent.click(await screen.findByRole('button', { name: 'ravi@gmial.com' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Check again' }));
    await screen.findByRole('dialog');
    expect(api.to(`POST ${ADMIN}/email-validations/e2/revalidate`)).toHaveLength(1);
  });
});

describe('Email validations, more cases', () => {
  const odd = record({ email: 'who@acme.com', verdict: 'unknown' }, { id: 'e4', createdBy: 'robot@acme.com' });
  const blank = record({ email: 'blank@acme.com' }, { id: 'e5' });
  const many = (n: number) => Array.from({ length: n }, (_, i) => record({ email: `p${i}@acme.com`, verdict: 'valid' }, { id: `m${i}` }));

  it('shows nothing when the stats answer is empty, and an unknown failing test by its key', async () => {
    mockApi({ [`GET ${ADMIN}/email-validations/stats`]: null });
    const { unmount } = page();
    await waitFor(() => expect(screen.queryByLabelText('Loading')).not.toBeInTheDocument());
    expect(screen.queryByText('Checks')).not.toBeInTheDocument();
    unmount();
    mockApi({ [`GET ${ADMIN}/email-validations/stats`]: { ...stats, failing: [{ key: 'greylisted', count: 2 }] } });
    page();
    expect(await screen.findByText('greylisted')).toBeInTheDocument();
  });

  it('shows unknown and missing verdicts, and who made the check', async () => {
    mockApi({ [`GET ${ADMIN}/email-validations/stats`]: stats, [`GET ${M}/email-validations`]: pageOf([odd, blank]) });
    page();
    await userEvent.click(screen.getByRole('button', { name: 'Log' }));
    const row = (await screen.findByRole('button', { name: 'who@acme.com' })).closest('tr')!;
    expect(within(row).getByText('unknown')).toBeInTheDocument();
    expect(within(row).getByText('robot@acme.com')).toBeInTheDocument();
    const blankRow = screen.getByRole('button', { name: 'blank@acme.com' }).closest('tr')!;
    expect(within(blankRow).getAllByText('—')).toHaveLength(2);
  });

  it('searches the log, pages through it and shows a failed or empty one', async () => {
    const api = mockApi({
      [`GET ${ADMIN}/email-validations/stats`]: stats,
      [`GET ${M}/email-validations`]: (c: { query: URLSearchParams }) =>
        c.query.get('q') === 'none' ? pageOf([]) : { items: many(25), total: 30, page: Number(c.query.get('page')), pageSize: 25 },
    });
    page();
    await userEvent.click(screen.getByRole('button', { name: 'Log' }));
    expect(await screen.findByText('1–25 of 30')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByText('26–30 of 30')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(await screen.findByText('1–25 of 30')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Search'), 'none');
    expect(await screen.findByText('No checks match.')).toBeInTheDocument();
    expect(api.to(`GET ${M}/email-validations`).at(-1)?.query.get('page')).toBe('1');
  });

  it('shows a failed log', async () => {
    mockApi({ [`GET ${ADMIN}/email-validations/stats`]: stats, [`GET ${M}/email-validations`]: { status: 500, body: { error: 'Log is down' } } });
    page();
    await userEvent.click(screen.getByRole('button', { name: 'Log' }));
    expect(await screen.findByText('Log is down')).toBeInTheDocument();
  });

  it('closes the dialogs, and names an unknown test by its key', async () => {
    mockApi({
      [`GET ${ADMIN}/email-validations/stats`]: stats,
      [`GET ${M}/email-validations`]: pageOf([good]),
      [`POST ${ADMIN}/email-validations`]: { record: good, checks: [{ key: 'greylisted', passed: false }] },
    });
    page();
    await userEvent.click(await screen.findByRole('button', { name: 'Check an email' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Check an email' }));
    await userEvent.type(within(screen.getByRole('dialog')).getByLabelText('Email'), 'asha@acme.com');
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Check' }));
    const result = await screen.findByRole('dialog', { name: 'asha@acme.com' });
    expect(within(result).getByText('greylisted')).toBeInTheDocument();
    expect(within(result).getByText('Failed')).toBeInTheDocument();
    await userEvent.click(within(result).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('lets a member close a check with the button', async () => {
    mockApi({ [`GET ${ADMIN}/email-validations/stats`]: stats, [`GET ${M}/email-validations`]: pageOf([good]) });
    page(member);
    await userEvent.click(screen.getByRole('button', { name: 'Log' }));
    await userEvent.click(await screen.findByRole('button', { name: 'asha@acme.com' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
