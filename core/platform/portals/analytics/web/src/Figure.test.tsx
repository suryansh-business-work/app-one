import { formatDate, formatValue } from '@dashapp/platform-ui';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Part, WidgetReading } from './api.ts';
import { FigureBody } from './Figure.tsx';
import { admin, reading, show, window2 } from './fixtures.ts';

const part = (label: string, value: number, previous: number): Part => ({ key: label, label, value, previous });
const draw = (over: Parameters<typeof reading>[0], chart: WidgetReading['chart'] = 'number', session = admin) => show(<FigureBody title="Deals" reading={reading(over)} chart={chart} window={window2} />, session);

describe('FigureBody', () => {
  it.each([
    ['hidden', /a portal that is not open to you/],
    ['gone', /no longer exists/],
    ['waiting', /Nothing is counted yet/],
  ] as const)('says why there is no figure: %s', (state, text) => {
    draw({ state });
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('shows the figure, how it moved and since when it is counted', () => {
    draw({ since: '2026-12-01' });
    expect(screen.getByText('12')).toBeInTheDocument();
    expect(screen.getByText('+50% vs the period before')).toBeInTheDocument();
    expect(screen.getByText(`Counted since ${formatDate('2026-12-01')}; days before it are not known.`)).toBeInTheDocument();
  });

  it.each(['line', 'bar'] as const)('draws its course as a %s, with a table', async (chart) => {
    draw({}, chart);
    expect(screen.getByText('Day by day')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Table' }));
    expect(screen.getByRole('cell', { name: '7' })).toBeInTheDocument();
  });

  it('writes a course of durations in minutes', () => {
    draw({ format: 'duration', series: [60_000, 120_000] }, 'line');
    expect(screen.getByText('Day by day (minutes)')).toBeInTheDocument();
  });

  it('draws parts of a whole, the small ones together', async () => {
    const parts = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k, i) => part(k, 10 - i, 1));
    draw({ parts, format: 'currency' }, 'parts');
    await userEvent.click(screen.getByRole('button', { name: 'Table' }));
    const rows = screen.getAllByRole('row');
    expect(rows).toHaveLength(7);
    expect(within(rows[6]!).getByRole('cell', { name: 'The rest' })).toBeInTheDocument();
    expect(within(rows[6]!).getByRole('cell', { name: formatValue(9, 'currency') })).toBeInTheDocument();
  });

  it('keeps a few parts as they are', () => {
    draw({ parts: [part('Won', 3, 1)] }, 'parts');
    expect(screen.getByText('Won is the largest part, 100% of 3.')).toBeInTheDocument();
  });

  it('lists parts with the difference to before', () => {
    draw({ parts: [part('Won', 5, 2), part('Lost', 1, 4), part('Open', 3, 3)] }, 'list');
    expect(screen.getByRole('row', { name: 'Won 5 2 +3' })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: 'Lost 1 4 −3' })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: 'Open 3 3 No change' })).toBeInTheDocument();
  });

  it('says when a list has nothing on it', () => {
    draw({}, 'list');
    expect(screen.getByText(/Nothing in this period/)).toBeInTheDocument();
  });

  it('leads to the list behind it only in a portal that is open to this organization', () => {
    const place = { portal: 'crm', section: 'deals', label: 'Deals' };
    const org = admin.orgs[0]!;
    const { unmount } = draw({ place }, 'number', { ...admin, orgs: [{ ...org, portals: ['analytics', 'crm'] }] });
    expect(screen.getByRole('link', { name: 'Open Deals in CRM' })).toHaveAttribute('href', 'https://crm.dashapp.cloud/o/acme/deals');
    unmount();
    draw({ place });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('knows no place in a portal that is not there', () => {
    draw({ place: { portal: 'nowhere', section: 'x', label: 'X' } });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
