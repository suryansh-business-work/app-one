import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { formatValue } from '../format.ts';
import { renderPage } from '../testing.tsx';
import { Card, formatMoney, KeyValues, Stat, StatusChip } from './display.tsx';
import { check, zodErrors } from './validation.ts';

describe('formatMoney', () => {
  it('formats in rupees by default, in a given currency, and shows a dash for no amount', () => {
    expect(formatMoney(1234.5)).toBe(formatValue(1234.5, 'currency', 'INR'));
    expect(formatMoney(1234.5, 'USD')).toBe(formatValue(1234.5, 'currency', 'USD'));
    expect(formatMoney(null)).toBe('—');
    // A currency somebody wrote by hand, or none.
    expect(formatMoney(1234.5, 'Rupees')).toBe(`Rupees ${formatValue(1234.5, 'number')}`);
    expect(formatMoney(1234.5, '')).toBe(formatValue(1234.5, 'number'));
    expect(formatMoney(undefined)).toBe('—');
  });
});

describe('KeyValues', () => {
  it('lists labels with their values and a dash for empty ones', () => {
    renderPage(<KeyValues columns={3} items={[['Name', 'Asha'], ['Phone', null], ['Email', undefined], ['Notes', ''], ['Age', 0]]} />);
    const terms = screen.getAllByRole('term').map((t) => t.textContent);
    const values = screen.getAllByRole('definition').map((d) => d.textContent);
    expect(terms).toEqual(['Name', 'Phone', 'Email', 'Notes', 'Age']);
    expect(values).toEqual(['Asha', '—', '—', '—', '0']);
  });
});

describe('StatusChip, Card and Stat', () => {
  it('shows a chip in the neutral tone by default', () => {
    renderPage(<><StatusChip label="Draft" /><StatusChip label="Paid" tone="good" /></>);
    expect(screen.getByText('Draft')).toBeInTheDocument();
    expect(screen.getByText('Paid')).toBeInTheDocument();
  });

  it('draws a card with a title and action, either alone, or neither', () => {
    renderPage(
      <>
        <Card title="Both" action={<button type="button">Edit</button>}>one</Card>
        <Card title="Title only">two</Card>
        <Card action={<button type="button">Act</button>}>three</Card>
        <Card>four</Card>
      </>,
    );
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Both', 'Title only']);
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Act' })).toBeInTheDocument();
    expect(screen.getByText('four')).toBeInTheDocument();
  });

  it('shows a stat with and without its hint', () => {
    const { container } = renderPage(<><Stat label="Open" value="12" hint="Not won yet" /><Stat label="Closed" value="3" /></>);
    expect(screen.getByText('Not won yet')).toBeInTheDocument();
    expect(within(container).getByText('Closed').parentElement?.textContent).toBe('Closed3');
  });
});

describe('zodErrors', () => {
  it('puts a whole-value problem under "_" and keeps the first message per path', () => {
    expect(check(z.string(), 5).errors).toEqual({ _: expect.any(String) });
    expect(zodErrors({ issues: [{ path: ['a'], message: 'first' }, { path: ['a'], message: 'second' }] })).toEqual({ a: 'first' });
  });
});
