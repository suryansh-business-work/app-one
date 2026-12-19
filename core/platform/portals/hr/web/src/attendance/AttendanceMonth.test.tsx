import { formatDate } from '@dashapp/platform-ui';
import { mockApi, renderPage } from '@dashapp/platform-ui/testing';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { admin, HR, member } from '../fixtures.ts';
import { AttendanceMonth, cellOf, type Month, type MonthRow } from './AttendanceMonth.tsx';

const row = (over: Partial<MonthRow>): MonthRow => ({ id: 'e1', name: 'Asha Rao', email: 'asha@acme.com', department: 'Tech', joinDate: '2025-01-06', exitDate: null, marks: {}, leave: [], ...over });
const asha = row({ marks: { '2026-06-01': { id: 'a1', status: 'present', hours: 7.5, from: 'tracker' }, '2026-06-02': { id: 'a2', status: 'remote', hours: null, from: 'hr' } }, leave: ['2026-06-03'] });
const ravi = row({ id: 'e2', name: 'Ravi Kumar', email: 'ravi@acme.com', department: 'Sales', joinDate: '2026-06-04', exitDate: '2026-06-09' });
const month = (over: Partial<Month> = {}): Month => ({ month: '2026-06', from: '2026-06-01', to: '2026-06-30', today: '2026-06-10', weeklyOffs: [0, 6], holidays: ['2026-06-05'], rows: [asha, ravi], ...over });
const open = (path = '/o/acme/attendance-month?month=2026-06') => renderPage(<AttendanceMonth title="Attendance month" />, { ...admin, path });
const label = (v: unknown) => ({ present: 'Present', remote: 'Working remotely' })[String(v)] ?? String(v);

describe('Attendance month', () => {
  it('says what each day is', () => {
    const m = month();
    const day = (r: MonthRow, d: string) => cellOf(m, r, d, label);
    expect(day(asha, '2026-06-01')).toEqual({ sign: 'P', words: 'Present, 7.5 hours, from the time tracker' });
    expect(day(asha, '2026-06-02')).toEqual({ sign: 'W', words: 'Working remotely, marked by HR' });
    expect(day(asha, '2026-06-03')).toEqual({ sign: 'L', words: 'On leave' });
    expect(day(asha, '2026-06-05')).toEqual({ sign: 'H', words: 'Holiday' });
    expect(day(asha, '2026-06-06')).toEqual({ sign: '', words: 'Day off' });
    expect(day(asha, '2026-06-08')).toEqual({ sign: '–', words: 'No mark' });
    expect(day(asha, '2026-06-12').sign).toBe('');
    expect(day(ravi, '2026-06-03').words).toBe('Not here');
    expect(day(ravi, '2026-06-10').words).toBe('Not here');
    expect(day(row({ joinDate: null, marks: { '2026-06-08': { id: 'x', status: 'late', hours: null, from: 'import' } } }), '2026-06-08')).toEqual({ sign: 'l', words: 'late, import' });
  });

  it('shows the month, counts the marks and marks a day from its cell', async () => {
    const api = mockApi({ [`GET ${HR}/attendance`]: month(), [`POST ${HR}/attendance`]: { marked: 1, unknown: [] } });
    open();
    const table = await screen.findByRole('table', { name: 'Attendance of June 2026' });
    expect(api.to(`GET ${HR}/attendance`)[0]!.query.get('month')).toBe('2026-06');
    // Asha: one present, one remote, no half day or absence, and 4, 8, 9 and 10 June without a mark.
    expect(within(table).getAllByRole('row')[1]!.textContent).toMatch(/11004$/);
    await userEvent.click(within(table).getByRole('button', { name: `Asha Rao, ${formatDate('2026-06-02')}: Working remotely, marked by HR` }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Working remotely')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Note'), 'Asked by phone');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save mark' }));
    expect(await screen.findByText('1 person marked.', undefined, { timeout: 10_000 })).toBeInTheDocument();
    expect(api.to(`POST ${HR}/attendance`)[0]!.body).toEqual({ day: '2026-06-02', status: 'remote', employees: ['asha@acme.com'], note: 'Asked by phone' });
  });

  it('marks everyone without a mark, in a month of its own', async () => {
    const rows = [row({}), row({ id: 'e3', name: 'Nia Shah', email: 'nia@acme.com' })];
    const api = mockApi({ [`GET ${HR}/attendance`]: month({ rows }), [`POST ${HR}/attendance`]: { marked: 2, unknown: [] } });
    open();
    expect(await screen.findByRole('table')).toBeInTheDocument();
    // One department needs no filter.
    expect(screen.queryByLabelText('Department')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mark attendance' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save mark' }));
    expect(await within(dialog).findByText('Choose at least one person.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Choose all 2 without a mark' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save mark' }));
    expect(await screen.findByText('2 people marked.', undefined, { timeout: 10_000 })).toBeInTheDocument();
    expect(api.to(`POST ${HR}/attendance`)[0]!.body).toEqual({ day: '2026-06-10', status: 'present', employees: ['asha@acme.com', 'nia@acme.com'], note: null });
  });

  it('goes through the months and the departments', async () => {
    const api = mockApi({ [`GET ${HR}/attendance`]: ({ query }: { query: URLSearchParams }) => month({ month: query.get('month')! }) });
    open();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Department'));
    await userEvent.click(await screen.findByRole('option', { name: 'Tech' }));
    expect(screen.queryByText('Ravi Kumar')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByRole('table', { name: 'Attendance of May 2026' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(await screen.findByRole('table', { name: 'Attendance of June 2026' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: `Asha Rao, ${formatDate('2026-06-08')}: No mark` }));
    expect(within(screen.getByRole('dialog')).getByText('Present')).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.to(`POST ${HR}/attendance`)).toHaveLength(0);
  });

  it('opens this month for a wrong address and says when nobody was here', async () => {
    const api = mockApi({ [`GET ${HR}/attendance`]: ({ query }: { query: URLSearchParams }) => month({ month: query.get('month')!, rows: [] }) });
    open('/o/acme/attendance-month?month=soon');
    expect(await screen.findByText('Nobody worked here in this month.')).toBeInTheDocument();
    expect(api.to(`GET ${HR}/attendance`)[0]!.query.get('month')).toMatch(/^\d{4}-\d{2}$/);
  });

  it('is not for members', () => {
    const api = mockApi({});
    renderPage(<AttendanceMonth title="Attendance month" />, member);
    expect(screen.getByText(/Only HR managers can open this/)).toBeInTheDocument();
    expect(api.calls).toHaveLength(0);
  });
});
