import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { HorizontalBarChart } from './HorizontalBarChart.tsx';

function Boom({ fail }: Readonly<{ fail: boolean }>) {
  if (fail) throw new Error('boom');
  return <p>Fine</p>;
}

describe('ErrorBoundary', () => {
  it('shows the fallback on a crash and tries again when the key changes', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { rerender } = render(<ErrorBoundary resetKey="a"><Boom fail /></ErrorBoundary>);
    expect(screen.getByText('This part of the page could not be shown. Reload to try again.')).toBeInTheDocument();
    rerender(<ErrorBoundary resetKey="b"><Boom fail={false} /></ErrorBoundary>);
    expect(screen.getByText('Fine')).toBeInTheDocument();
    spy.mockRestore();
  });
});

describe('HorizontalBarChart', () => {
  const rows = [{ label: 'Hot', count: 4 }, { label: 'Warm', count: 2 }, { label: 'Cold', count: 0 }];

  it('draws one row per category, each bar sized against the largest, with a table alternative', async () => {
    render(<HorizontalBarChart title="Classifications" rows={rows} seriesLabel="Leads" categoryLabel="Classification" summary="Scored leads by classification. Hot: 4, Warm: 2, Cold: 0" emptyText="No scored leads yet." />);
    const chart = screen.getByRole('img', { name: 'Scored leads by classification. Hot: 4, Warm: 2, Cold: 0' });
    expect(chart.querySelector('[data-bar="Hot"]')).toHaveStyle({ width: '100%' });
    expect(chart.querySelector('[data-bar="Warm"]')).toHaveStyle({ width: '50%' });
    expect(chart.querySelector('[data-bar="Cold"]')).toHaveStyle({ width: '0%' });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Table' }));
    const table = screen.getByRole('table', { name: 'Classifications' });
    expect(table).toHaveTextContent('Classification');
    expect(table).toHaveTextContent('Warm2');
  });

  it('shows the empty text when every count is zero', () => {
    render(<HorizontalBarChart title="Classifications" rows={[{ label: 'Hot', count: 0 }]} seriesLabel="Leads" summary="" emptyText="No scored leads yet." />);
    expect(screen.getByText('No scored leads yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Table' })).not.toBeInTheDocument();
  });
});
