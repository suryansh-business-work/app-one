import { renderPage } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PeriodBar, periodQuery, rangeSchema } from './Period.tsx';

describe('periodQuery', () => {
  it('sends a preset, or a range, with the viewer offset and a platform', () => {
    expect(periodQuery({ days: 30, platform: 'all' }, 330)).toBe('days=30&offset=330');
    expect(periodQuery({ days: 30, from: '2026-11-01', to: '2026-11-30', platform: 'ios' }, 0)).toBe('from=2026-11-01&to=2026-11-30&offset=0&platform=ios');
  });

  it('checks a range', () => {
    expect(rangeSchema.safeParse({ from: '2026-11-30', to: '2026-11-01' }).success).toBe(false);
    expect(rangeSchema.safeParse({ from: '2024-01-01', to: '2025-06-01' }).success).toBe(false);
    expect(rangeSchema.safeParse({ from: '2026-11-01', to: '2026-11-30' }).success).toBe(true);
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
    await userEvent.click(screen.getByRole('option', { name: 'Last year' }));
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
