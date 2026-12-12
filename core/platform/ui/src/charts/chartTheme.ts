import { formatDate, formatValue } from '../format.ts';
import type { ChartSpec } from '../types.ts';

/**
 * Categorical slots derived from the brand accent and violet: the two brand hues, then lighter and darker steps of
 * each, then neutrals. A series keeps its slot by order (option or portal order), never by rank.
 */
export const SERIES_COLORS = ['#d10f49', '#4a1fb8', '#f0789a', '#8f74e0', '#7d0a2d', '#2a1170', '#6a6573', '#b8b3c0'] as const;

export function seriesColor(index: number): string {
  return SERIES_COLORS[index % SERIES_COLORS.length] ?? SERIES_COLORS[0];
}

export function axisLabel(spec: ChartSpec, label: string): string {
  return spec.axis === 'date' ? formatDate(label) : label;
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** One-sentence takeaway, shown under the title and used as the chart's accessible description. */
export function summarize(spec: ChartSpec): string {
  const totals = spec.labels.map((_, i) => sum(spec.series.map((series) => series.data[i] ?? 0)));
  const total = sum(totals);
  if (total === 0) return 'No data yet.';
  const fmt = (value: number) => formatValue(value, spec.format, spec.currency);
  const peak = totals.indexOf(Math.max(...totals));
  const peakLabel = axisLabel(spec, spec.labels[peak] ?? '');
  // Percentages do not add up across categories, so only name the highest.
  if (spec.format === 'percent') return `Highest: ${peakLabel} at ${fmt(totals[peak] ?? 0)}.`;
  if (spec.axis === 'date') return `${fmt(total)} in ${spec.labels.length} days; busiest day ${peakLabel} with ${fmt(totals[peak] ?? 0)}.`;
  const top = totals[peak] ?? 0;
  const ties = totals.filter((value) => value === top).length;
  if (ties > 1) return `${ties} categories tie for the most, with ${fmt(top)} each (${fmt(total)} in total).`;
  return `${peakLabel} has the most: ${fmt(top)} of ${fmt(total)} (${Math.round((top / total) * 100)}%).`;
}
