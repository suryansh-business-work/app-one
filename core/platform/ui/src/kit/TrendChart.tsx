import { SpecChart } from '../charts/SpecChart.tsx';
import type { ChartSpec, ValueFormat } from '../types.ts';

export type TrendSeries = { key: string; label: string; data: number[] };

type Props = Readonly<{
  title: string;
  description?: string;
  /** A line over time, bars per category, or a doughnut of up to six parts. */
  type?: ChartSpec['type'];
  /** `date` labels are YYYY-MM-DD and read as dates. */
  axis?: ChartSpec['axis'];
  labels: string[];
  series: TrendSeries[];
  format?: ValueFormat;
  currency?: string;
  height?: number;
}>;

/**
 * A chart of figures a page computed itself (not a server chart spec): the same look, takeaway line, empty state and
 * "Table" alternative as the dashboards' charts. Percent figures are fractions (0.25 is 25%), as everywhere else.
 */
export function TrendChart({ title, description = '', type = 'line', axis = 'date', labels, series, format = 'number', currency, height }: Props) {
  const spec: ChartSpec = { id: title, title, description, type, axis, labels, series, format, currency };
  return <SpecChart spec={spec} height={height} />;
}
