import { formatValue } from '@dashapp/platform-ui';
import type { FigureFormat, Tile } from './api.ts';

/** The currency money figures are kept in. */
export const CURRENCY = 'INR';

const oneDecimal = (value: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value);

/** A duration in the largest unit that keeps it short: 850 ms, 12.4 sec, 38.5 min, 2.5 h. */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  if (ms >= 3_600_000) return `${oneDecimal(ms / 3_600_000)} h`;
  if (ms >= 60_000) return `${oneDecimal(ms / 60_000)} min`;
  if (ms >= 1000) return `${oneDecimal(ms / 1000)} sec`;
  return `${Math.round(ms)} ms`;
}

/** One figure as the dashboards write it. Percentages arrive as 0–100. */
export function formatFigure(value: number | null | undefined, format: FigureFormat): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  switch (format) {
    case 'currency':
      return formatValue(value, 'currency', CURRENCY);
    case 'percent':
      return `${oneDecimal(value)}%`;
    case 'duration':
      return formatDuration(value);
    case 'seconds':
      return `${oneDecimal(value)} sec`;
    case 'days':
      return `${oneDecimal(value)} days`;
    default:
      return formatValue(value, 'number');
  }
}

/** The change of a tile against the period before, in %; null when there is nothing to compare with. */
export function changeOf(tile: Pick<Tile, 'value' | 'previous'>): number | null {
  if (tile.value === null || tile.previous === null || tile.previous === 0) return null;
  return ((tile.value - tile.previous) / Math.abs(tile.previous)) * 100;
}

/** "+12.5% vs the period before", and whether that is good news. */
export function changeLine(tile: Tile): { text: string; tone: 'good' | 'bad' | 'neutral' } {
  const change = changeOf(tile);
  if (change === null) return { text: 'No earlier figure to compare', tone: 'neutral' };
  if (change === 0) return { text: 'Same as the period before', tone: 'neutral' };
  const better = change > 0 === tile.higherIsBetter;
  return { text: `${change > 0 ? '+' : ''}${oneDecimal(change)}% vs the period before`, tone: better ? 'good' : 'bad' };
}

/** "2026-12-01T10:00:00Z" as the viewer's date and time. */
export function when(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

/** A person as the pages name them: their id, or "Visitor" and the device for someone never signed in. */
export function personLabel(actor: string): string {
  return actor.startsWith('d:') ? `Visitor ${actor.slice(2, 10)}` : actor;
}
