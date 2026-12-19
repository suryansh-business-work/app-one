import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { board, show, tile } from './fixtures.ts';
import { BoardView, chartData, CountList, Loaded, RankedTable, Records, TileCard, TrendCard } from './Shared.tsx';

/** Switches the chart titled `title` to its table and returns that card. */
async function chartTable(title: string) {
  const card = screen.getByRole('heading', { name: title }).closest<HTMLElement>('.MuiCard-root')!;
  await userEvent.click(within(card).getByRole('button', { name: 'Table' }));
  return within(card);
}

describe('chartData', () => {
  it('turns percentages into fractions and durations into minutes', () => {
    expect(chartData([25, 50], 'percent')).toEqual({ data: [0.25, 0.5], format: 'percent' });
    expect(chartData([90_000, 120_000], 'duration')).toEqual({ data: [1.5, 2], format: 'number' });
    expect(chartData([10], 'currency')).toEqual({ data: [10], format: 'currency' });
    expect(chartData([3], 'days')).toEqual({ data: [3], format: 'number' });
  });
});

describe('Loaded', () => {
  it('keeps showing the data it has when a reload fails', () => {
    show(<Loaded state={{ data: 'Kept figures', error: new Error('Reload failed'), loading: false, reload: vi.fn() }}>{(d) => <p>{d}</p>}</Loaded>);
    expect(screen.getByText('Kept figures')).toBeInTheDocument();
    expect(screen.queryByText('Reload failed')).not.toBeInTheDocument();
  });

  it('shows a skeleton while it first loads', () => {
    show(<Loaded state={{ data: null, error: null, loading: true, reload: vi.fn() }}>{(d) => <p>{String(d)}</p>}</Loaded>);
    expect(screen.getByLabelText('Loading')).toBeInTheDocument();
  });
});

describe('TileCard', () => {
  it('shows a hint under the figure when the tile has one', () => {
    show(<TileCard tile={{ ...tile('t', 'Sign-ups', 4, 4), hint: 'From sign_up events' }} />);
    expect(screen.getByLabelText('Sign-ups')).toHaveTextContent('Same as the period before');
    expect(screen.getByText('From sign_up events')).toBeInTheDocument();
  });
});

describe('TrendCard', () => {
  it('draws durations in minutes and says so in the title', async () => {
    show(<TrendCard trend={{ key: 'time', title: 'Session length', format: 'duration', buckets: ['2026-12-01', '2026-12-02'], series: [{ key: 'avg', label: 'Average', values: [60_000, 180_000] }] }} />);
    const card = await chartTable('Session length (minutes)');
    expect(card.getByRole('cell', { name: '3' })).toBeInTheDocument();
  });

  it('draws percentages as percentages, with its description', async () => {
    show(<TrendCard description="Share of sessions with one screen" trend={{ key: 'bounce', title: 'Bounce rate', format: 'percent', buckets: ['2026-12-01'], series: [{ key: 'b', label: 'Bounce', values: [25] }] }} />);
    expect(screen.getByText('Share of sessions with one screen')).toBeInTheDocument();
    const card = await chartTable('Bounce rate');
    expect(card.getByRole('cell', { name: '25%' })).toBeInTheDocument();
  });
});

describe('CountList', () => {
  it('writes a dash for a key with no name', () => {
    show(<CountList title="Versions" counts={[{ key: '', count: 2 }]} />);
    expect(screen.getByRole('cell', { name: '—' })).toBeInTheDocument();
  });
});

describe('BoardView', () => {
  it('shows trends, breakdowns and the ranked table', async () => {
    show(
      <BoardView
        board={board([tile('r', 'Revenue', 1, 1)], {
          trends: [{ key: 'daily', title: 'Daily revenue', format: 'currency', buckets: ['2026-12-01'], series: [{ key: 'r', label: 'Revenue', values: [5] }] }],
          breakdowns: [
            { key: 'plans', title: 'By plan', format: 'number', slices: [{ key: 'pro', label: 'Pro', value: 3 }, { key: 'free', label: 'Free', value: 1 }] },
            { key: 'share', title: 'Refund share', format: 'percent', slices: [{ key: 'card', label: 'Card', value: 40 }] },
          ],
          table: { title: 'Top customers', columns: [['Collected', 'percent']], rows: [['Asha', [12, 7]]] },
        })}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Daily revenue' })).toBeInTheDocument();
    const plans = await chartTable('By plan');
    expect(plans.getByRole('cell', { name: 'Pro' })).toBeInTheDocument();
    const share = await chartTable('Refund share');
    expect(share.getByRole('cell', { name: '40%' })).toBeInTheDocument();
    // A value past the last named column has no meaning, so it is left out.
    expect(screen.getByRole('cell', { name: '12%' })).toBeInTheDocument();
    expect(screen.queryByRole('cell', { name: '7' })).not.toBeInTheDocument();
  });

  it('leaves out a ranked table with no rows', () => {
    show(<BoardView board={board([], { table: { title: 'Top customers', columns: [['Collected', 'currency']], rows: [] } })} />);
    expect(screen.queryByText('Top customers')).not.toBeInTheDocument();
  });
});

describe('RankedTable', () => {
  const table = { title: 'Top', columns: [['Paid', 'number'], ['Back', 'number']] as Array<[string, 'number']>, rows: 'ABCDEFGHI'.split('').map((n, i): [string, Array<number | null>] => [`Shop ${n}`, [i, i === 4 ? null : 10 - i]]) };
  const names = () => screen.getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell')[0]!.textContent);

  it('sorts by a figure, largest first and then smallest', async () => {
    show(<RankedTable table={table} />);
    await userEvent.click(screen.getByRole('button', { name: 'Paid' }));
    expect(names()[0]).toBe('Shop I');
    await userEvent.click(screen.getByRole('button', { name: 'Paid' }));
    expect(names()[0]).toBe('Shop A');
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(names()[0]).toBe('Shop A');
    expect(names().at(-1)).toBe('Shop E');
  });

  it('finds a row by name', async () => {
    show(<RankedTable table={table} />);
    await userEvent.type(screen.getByLabelText('Find by name'), 'shop c');
    expect(names()).toEqual(['Shop C']);
    await userEvent.type(screen.getByLabelText('Find by name'), 'x');
    expect(screen.getByText('Nothing by that name.')).toBeInTheDocument();
  });
});

describe('Records', () => {
  it('shows nothing for a module this portal does not have', () => {
    const { container } = show(<Records id="no-such-module" title="Nothing" />);
    expect(container).toBeEmptyDOMElement();
  });
});
