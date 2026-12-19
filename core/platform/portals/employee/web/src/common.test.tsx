import { checkForm, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import portal from '../../portal.json';
import { jsonList } from './api.ts';
import { BalanceTable, daysText, Status } from './common.tsx';
import { custom } from './custom.tsx';
import { member } from './fixtures.ts';
import { leaveSchema } from './schemas.ts';

describe('Shared pieces', () => {
  it('names a known status, the "rejected" word the page asks for, and anything else as it is', () => {
    renderPage(
      <>
        <Status value="pending" />
        <Status value="rejected" />
        <Status value="rejected" rejected="Rejected" />
        <Status value="on-hold" />
        <Status value={null} />
      </>,
      { session: member },
    );
    expect(screen.getByText('Pending')).toBeInTheDocument();
    expect(screen.getByText('Declined')).toBeInTheDocument();
    expect(screen.getByText('Rejected')).toBeInTheDocument();
    expect(screen.getByText('on-hold')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('counts days in words', () => {
    expect([daysText(1), daysText(1.5), daysText(0), daysText(null), daysText(undefined)]).toEqual(['1 day', '1.5 days', '0 days', '—', '—']);
  });

  it('says so when HR has set up no leave types', () => {
    renderPage(<BalanceTable balances={[]} />, { session: member });
    expect(screen.getByText('HR has not set up leave types yet.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('reads HR\'s JSON lists, and treats a missing or broken one as empty', () => {
    expect(jsonList('[{"label":"Basic"}]')).toEqual([{ label: 'Basic' }]);
    expect(jsonList(undefined)).toEqual([]);
    expect(jsonList('   ')).toEqual([]);
    expect(jsonList('{"label":"Basic"}')).toEqual([]);
    expect(jsonList('[not json')).toEqual([]);
  });

  it('keeps a half day only on a single date', () => {
    const base = { summary: 'Dentist', leaveType: 'casual', startDate: '2026-12-14', endDate: '2026-12-14', halfDay: 'first-half', handover: '' };
    expect(leaveSchema.validateSync(base).halfDay).toBe('first-half');
    expect(leaveSchema.validateSync({ ...base, endDate: '2026-12-15' }).halfDay).toBe('');
    expect(checkForm(leaveSchema, { ...base, endDate: '2026-12-13' }).errors).toMatchObject({ endDate: 'The last day cannot be before the first day' });
    expect(checkForm(leaveSchema, { ...base, endDate: '2027-12-13' }).errors).toMatchObject({ endDate: expect.stringContaining('at most') });
  });

  it('has a page for every custom section of the portal', () => {
    const ids = (portal as unknown as { sections: Array<{ id: string; kind: string }> }).sections.filter((s) => s.kind === 'custom').map((s) => s.id);
    expect(Object.keys(custom).sort()).toEqual([...ids, 'header', 'overview'].sort());
  });
});
