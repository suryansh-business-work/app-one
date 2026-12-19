import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ColorModeProvider } from '../colorMode.tsx';
import { SERIES_COLORS, SERIES_COLORS_DARK } from './chartTheme.ts';
import { FunnelChart, funnelRows, type FunnelStage } from './FunnelChart.tsx';
import { PartsChart, partsSummary } from './PartsChart.tsx';
import { ScoreQuickView, ScoreRing, scoreBand } from './ScoreRing.tsx';

type Drawn = { kind: string; data: { labels: string[]; datasets: Array<Record<string, unknown>> }; options: Record<string, any>; 'aria-label'?: string };
const drawn: Drawn[] = [];

// Chart.js cannot draw in jsdom: record what each chart is given instead.
vi.mock('react-chartjs-2', () => {
  const stub = (kind: string) => (props: Omit<Drawn, 'kind'>) => {
    drawn.push({ kind, ...props });
    return <canvas role="img" aria-label={props['aria-label']} data-kind={kind} />;
  };
  return { Doughnut: stub('doughnut'), PolarArea: stub('polar') };
});

const themed = (ui: ReactElement, mode: 'light' | 'dark' = 'light') => render(<ColorModeProvider initial={mode}>{ui}</ColorModeProvider>);

const stages: FunnelStage[] = [
  { key: 'new', label: 'New', count: 200 },
  { key: 'contacted', label: 'Contacted', count: 120 },
  { key: 'empty', label: 'Empty', count: 0 },
  { key: 'won', label: 'Won', count: 0, tone: 'good' },
  { key: 'lost', label: 'Lost', count: 30, tone: 'bad' },
];

describe('funnel', () => {
  it('works out shares and step-on rates', () => {
    expect(funnelRows([])).toEqual([]);
    const rows = funnelRows(stages);
    expect(rows[0]).toMatchObject({ share: 1, fromPrevious: null });
    expect(rows[1]).toMatchObject({ share: 0.6, fromPrevious: 0.6 });
    expect(rows[3]).toMatchObject({ share: 0, fromPrevious: 0 });
    expect(funnelRows([{ key: 'a', label: 'A', count: 0 }, { key: 'b', label: 'B', count: 4 }])[1]).toMatchObject({ share: 0, fromPrevious: 0 });
  });

  it('draws stages with phases, opens a stage and switches to a table', async () => {
    const onStageClick = vi.fn();
    themed(<FunnelChart title="Lead funnel" stages={stages} unit="leads" onStageClick={onStageClick}
      phases={[{ label: 'Qualify', from: 'new', to: 'contacted' }, { label: 'Missing', from: 'nope', to: 'won' }, { label: 'Backwards', from: 'won', to: 'new' }]} />);
    const list = screen.getByRole('list', { name: 'Lead funnel' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    await userEvent.click(screen.getByRole('button', { name: 'Contacted: 120 leads, 60% of the top, 60% from the stage before' }));
    expect(onStageClick).toHaveBeenCalledWith(expect.objectContaining({ key: 'contacted' }));
    expect(screen.getByRole('button', { name: 'New: 200 leads, 100% of the top' })).toBeInTheDocument();
    expect(screen.getByLabelText('Phases')).toHaveTextContent('Qualify');
    expect(screen.getByLabelText('Phases')).not.toHaveTextContent('Missing');
    expect(screen.getByLabelText('Phases')).not.toHaveTextContent('Backwards');

    await userEvent.click(screen.getByRole('button', { name: 'Table' }));
    const table = screen.getByRole('table', { name: 'Lead funnel' });
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('New200100%—');
    await userEvent.click(screen.getByRole('button', { name: 'Chart' }));
    expect(screen.getByRole('list', { name: 'Lead funnel' })).toBeInTheDocument();
  });

  it('shows stages as images without a click handler, in dark mode, and says when there are none', () => {
    const view = themed(<FunnelChart title="Deals" stages={stages.slice(0, 2)} />, 'dark');
    expect(screen.getByRole('img', { name: 'New: 200, 100% of the top' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Phases')).not.toBeInTheDocument();
    view.unmount();
    themed(<FunnelChart title="Deals" stages={[]} />);
    expect(screen.getByText('No stages yet.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Table' })).not.toBeInTheDocument();
  });
});

describe('PartsChart', () => {
  it('sums up parts', () => {
    expect(partsSummary([])).toBe('No data yet.');
    expect(partsSummary([{ label: 'A', value: 0 }])).toBe('No data yet.');
    expect(partsSummary([{ label: 'A', value: 30 }, { label: 'B', value: 90 }, { label: 'C', value: 30 }])).toBe('B is the largest part, 60% of 150.');
  });

  it('draws a doughnut with theme colours and tooltips, and a table', async () => {
    themed(<PartsChart title="Leads by source" parts={[{ label: 'Web', value: 30 }, { label: 'Ads', value: 10, color: '#123456' }]} />);
    expect(screen.getByRole('img', { name: 'Leads by source. Web is the largest part, 75% of 40.' })).toBeInTheDocument();
    const { kind, data, options } = drawn.at(-1)!;
    expect(kind).toBe('doughnut');
    expect(data.datasets[0]!.backgroundColor).toEqual([SERIES_COLORS[0], '#123456']);
    expect(options.cutout).toBe('62%');
    expect(options.plugins.tooltip.callbacks.label({ label: 'Web', raw: 1200 })).toBe(`Web: ${(1200).toLocaleString()}`);
    await userEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(within(screen.getByRole('table', { name: 'Leads by source' })).getAllByRole('row')[1]).toHaveTextContent('Web30');
    await userEvent.click(screen.getByRole('button', { name: 'Chart' }));
    expect(screen.getByRole('img')).toBeInTheDocument();
  });

  it('draws a polar chart in dark mode with its own format, and nothing when empty', () => {
    const view = themed(<PartsChart title="Spend" kind="polar" height={160} format={(v) => `₹${v}`} parts={[{ label: 'Ads', value: 5 }]} />, 'dark');
    const { kind, data, options } = drawn.at(-1)!;
    expect(kind).toBe('polar');
    expect(data.datasets[0]!.backgroundColor).toEqual([SERIES_COLORS_DARK[0]]);
    expect(options.scales.r.ticks.display).toBe(false);
    expect(options.plugins.tooltip.callbacks.label({ label: 'Ads', raw: 5 })).toBe('Ads: ₹5');
    view.unmount();
    themed(<PartsChart title="Spend" parts={[]} />);
    expect(screen.getByText('No data yet.')).toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});

describe('scores', () => {
  it('bands a score', () => {
    expect(scoreBand(null)).toBe('none');
    expect(scoreBand(undefined)).toBe('none');
    expect(scoreBand(Number.NaN)).toBe('none');
    expect(scoreBand(70)).toBe('high');
    expect(scoreBand(40)).toBe('medium');
    expect(scoreBand(39)).toBe('low');
    expect(scoreBand(8, 10)).toBe('high');
    expect(scoreBand(50, 100, [60, 50])).toBe('medium');
  });

  it('draws a ring with the score, or a dash when not scored', () => {
    themed(<><ScoreRing score={86.4} /><ScoreRing score={null} label="Quality" size={20} /><ScoreRing score={150} max={120} /></>);
    expect(screen.getByRole('img', { name: 'Score: 86 out of 100' })).toHaveTextContent('86');
    expect(screen.getByRole('img', { name: 'Quality: not scored' })).toHaveTextContent('—');
    expect(screen.getByRole('img', { name: 'Score: 150 out of 120' })).toBeInTheDocument();
  });

  it('opens a quick view with the class and each factor', async () => {
    const onRowClick = vi.fn();
    themed(
      <div onClick={onRowClick}>
        <ScoreQuickView score={72} classification="Qualified" label="Quality score" footer={<span>Checked today</span>}
          factors={[{ label: 'Followers', points: 20, max: 25, note: '12k on Instagram' }, { label: 'Bonus', points: 3, max: 0 }]} />
      </div>,
    );
    expect(screen.getByText('Qualified')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Quality score details' }));
    expect(onRowClick).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Quality score details' });
    expect(dialog).toHaveTextContent('72 out of 100 · Qualified');
    expect(within(dialog).getByRole('progressbar', { name: 'Followers: 20 of 25' })).toHaveAttribute('aria-valuenow', '80');
    expect(within(dialog).getByRole('progressbar', { name: 'Bonus: 3 of 0' })).toHaveAttribute('aria-valuenow', '0');
    expect(within(dialog).getByText('12k on Instagram')).toBeInTheDocument();
    expect(within(dialog).getByText('Checked today')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByText('Followers'));
    expect(onRowClick).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'Quality score details' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens a quick view for an unscored record', async () => {
    themed(<ScoreQuickView score={undefined} />);
    await userEvent.click(screen.getByRole('button', { name: 'Score details' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Not scored yet');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });
});
