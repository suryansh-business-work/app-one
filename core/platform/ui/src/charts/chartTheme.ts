import { t } from '../i18n/texts.ts';
import { formatDate, formatValue } from '../format.ts';
import type { ChartSpec } from '../types.ts';

/**
 * Categorical slots derived from the brand accent and violet: the two brand hues, then lighter and darker steps of
 * each, then neutrals. A series keeps its slot by order (option or portal order), never by rank.
 */
export const SERIES_COLORS = ['#d10f49', '#4a1fb8', '#f0789a', '#8f74e0', '#7d0a2d', '#2a1170', '#6a6573', '#b8b3c0'] as const;

/** The same slots for dark surfaces: the dark mode's brand accent and violet, then their steps and neutrals. */
export const SERIES_COLORS_DARK = ['#ff4d7d', '#b49cff', '#ff9db8', '#7d5ce6', '#c21a4f', '#d9ccff', '#aaa5b3', '#5f5a68'] as const;

export function seriesColor(index: number, mode: 'light' | 'dark' = 'light'): string {
  if (mode === 'dark') return SERIES_COLORS_DARK[index % SERIES_COLORS_DARK.length] ?? SERIES_COLORS_DARK[0];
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
  if (total === 0) return t('No data yet.');
  const fmt = (value: number) => formatValue(value, spec.format, spec.currency);
  const peak = totals.indexOf(Math.max(...totals));
  const peakLabel = axisLabel(spec, spec.labels[peak] ?? '');
  // Percentages do not add up across categories, so only name the highest.
  if (spec.format === 'percent') return t('Highest: {{label}} at {{value}}.', { label: peakLabel, value: fmt(totals[peak] ?? 0) });
  if (spec.axis === 'date') {
    return t('{{total}} in {{count}} days; busiest day {{label}} with {{value}}.', { total: fmt(total), count: spec.labels.length, label: peakLabel, value: fmt(totals[peak] ?? 0) });
  }
  const top = totals[peak] ?? 0;
  const ties = totals.filter((value) => value === top).length;
  if (ties > 1) return t('{{count}} categories tie for the most, with {{value}} each ({{total}} in total).', { count: ties, value: fmt(top), total: fmt(total) });
  return t('{{label}} has the most: {{value}} of {{total}} ({{share}}%).', { label: peakLabel, value: fmt(top), total: fmt(total), share: Math.round((top / total) * 100) });
}
