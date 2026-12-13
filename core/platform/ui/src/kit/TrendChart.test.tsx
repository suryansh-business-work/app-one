import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderPage } from '../testing.tsx';
import { TrendChart } from './TrendChart.tsx';

describe('TrendChart', () => {
  it('draws a series with its takeaway, and offers it as a table', async () => {
    renderPage(<TrendChart title="Sessions" description="Visits per day" labels={['2026-12-01', '2026-12-02']} series={[{ key: 's', label: 'Sessions', data: [3, 5] }]} />);
    expect(screen.getByText('Sessions', { selector: 'h3' })).toBeInTheDocument();
    expect(screen.getByText('Visits per day')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Sessions\. 8 in 2 days/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(screen.getByRole('columnheader', { name: 'Date' })).toBeInTheDocument();
    expect(screen.getByRole('cell', { name: '5' })).toBeInTheDocument();
  });

  it('says when there is nothing to draw', () => {
    renderPage(<TrendChart title="Spend" type="bar" axis="category" labels={['AI']} series={[{ key: 'a', label: 'Spend', data: [0] }]} format="currency" />);
    expect(screen.getByText('No data yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Table' })).not.toBeInTheDocument();
  });
});

describe('SpecChart', () => {
  it('is exported for server chart specs', async () => {
    const { SpecChart } = await import('../index.ts');
    renderPage(<SpecChart spec={{ id: 'c', title: 'Leads', description: '', type: 'bar', axis: 'category', labels: ['Web'], series: [{ key: 'n', label: 'Leads', data: [4] }], format: 'number' }} />);
    expect(screen.getByText('Leads', { selector: 'h3' })).toBeInTheDocument();
  });
});
