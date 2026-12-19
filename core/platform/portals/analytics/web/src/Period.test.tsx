import { checkForm, renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { pastMonths, PeriodBar, periodQuery, rangeSchema } from './Period.tsx';

describe('periodQuery', () => {
  it('sends a preset, or a range, with the viewer offset and a platform', () => {
    expect(periodQuery({ days: 30, platform: 'all' }, 330)).toBe('days=30&offset=330');
    expect(periodQuery({ days: 30, from: '2026-11-01', to: '2026-11-30', platform: 'ios' }, 0)).toBe('from=2026-11-01&to=2026-11-30&offset=0&platform=ios');
  });

  it('sends a named period and what it is compared with', () => {
    expect(periodQuery({ days: 30, preset: 'last-month', platform: 'all', compare: 'year' }, 330)).toBe('preset=last-month&offset=330&compare=year');
    expect(periodQuery({ days: 30, platform: 'all', compare: 'previous' }, 0)).toBe('days=30&offset=0');
  });

  it('names the last two years of months', () => {
    const months = pastMonths(new Date(2026, 1, 28));
    expect(months).toHaveLength(24);
    expect(months[0]).toEqual(['2026-02', expect.stringContaining('2026')]);
    expect([months[1]![0], months[2]![0], months[23]![0]]).toEqual(['2026-01', '2025-12', '2024-03']);
  });

  it('checks a range', () => {
    expect(checkForm(rangeSchema, { from: '2026-11-30', to: '2026-11-01' }).errors).toEqual({ to: 'The start must be on or before the end' });
    expect(checkForm(rangeSchema, { from: '2024-01-01', to: '2025-06-01' }).errors).toEqual({ to: 'A range can cover at most a year' });
    expect(checkForm(rangeSchema, { from: '2026-11-01', to: '2026-11-30' }).errors).toEqual({});
  });
});

describe('PeriodBar', () => {
  it('picks a preset and a platform', async () => {
    const onChange = vi.fn();
    renderPage(<PeriodBar value={{ days: 30, platform: 'all' }} onChange={onChange} platforms />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Period' }));
    await userEvent.click(screen.getByRole('option', { name: 'Last 7 days' }));
    expect(onChange).toHaveBeenLastCalledWith({ days: 7, platform: 'all' });
    await userEvent.click(screen.getByRole('combobox', { name: 'Platform' }));
    await userEvent.click(screen.getByRole('option', { name: 'iOS' }));
    expect(onChange).toHaveBeenLastCalledWith({ days: 30, platform: 'ios' });
  });

  it('picks a named period, a month and last year to compare with', async () => {
    const onChange = vi.fn();
    const pick = async (box: string, option: string) => {
      await userEvent.click(screen.getByRole('combobox', { name: box }));
      await userEvent.click(screen.getByRole('option', { name: option }));
    };
    const months = pastMonths();
    const view = renderPage(<PeriodBar value={{ days: 30, platform: 'all', preset: 'today' }} onChange={onChange} compares />);
    expect(screen.getByRole('combobox', { name: 'Period' })).toHaveTextContent('Today');
    await pick('Period', 'This month');
    expect(onChange).toHaveBeenLastCalledWith({ days: 30, platform: 'all', preset: 'this-month' });
    await pick('Period', 'A month…');
    expect(onChange).toHaveBeenLastCalledWith({ days: 30, platform: 'all', preset: months[0]![0] });
    await pick('Compare with', 'The same time last year');
    expect(onChange).toHaveBeenLastCalledWith({ days: 30, platform: 'all', preset: 'today', compare: 'year' });
    view.unmount();
    renderPage(<PeriodBar value={{ days: 30, platform: 'all', preset: months[0]![0], compare: 'year' }} onChange={onChange} compares />);
    await pick('Month', months[3]![1]);
    expect(onChange).toHaveBeenLastCalledWith({ days: 30, platform: 'all', preset: months[3]![0], compare: 'year' });
  });

  it('refuses a range that ends before it starts', async () => {
    const onChange = vi.fn();
    renderPage(<PeriodBar value={{ days: 30, platform: 'all' }} onChange={onChange} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Period' }));
    await userEvent.click(screen.getByRole('option', { name: 'Dates…' }));
    await userEvent.type(screen.getByLabelText('From'), '2026-11-30');
    await userEvent.type(screen.getByLabelText('To'), '2026-11-01');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getByText('The start must be on or before the end')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('opens on a range it was given, applies it, and goes back to a preset', async () => {
    const onChange = vi.fn();
    const value = { days: 30, from: '2026-11-01', to: '2026-11-30', platform: 'web' };
    renderPage(<PeriodBar value={value} onChange={onChange} />);
    expect(screen.getByLabelText('From')).toHaveValue('2026-11-01');
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onChange).toHaveBeenLastCalledWith(value);
    await userEvent.click(screen.getByRole('combobox', { name: 'Period' }));
    await userEvent.click(screen.getByRole('option', { name: 'Last 365 days' }));
    expect(onChange).toHaveBeenLastCalledWith({ days: 365, platform: 'web' });
    expect(screen.queryByLabelText('From')).not.toBeInTheDocument();
  });

  it('asks for both dates', async () => {
    renderPage(<PeriodBar value={{ days: 30, platform: 'all' }} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Period' }));
    await userEvent.click(screen.getByRole('option', { name: 'Dates…' }));
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(screen.getAllByText('Use a date like 2026-12-31')).toHaveLength(2);
  });
});
