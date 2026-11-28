import type { Collection, Document } from 'mongodb';
import type { RecordDoc } from './records.ts';
import { optionLabel, type ChartSpec, type Filter, type KpiSpec, type KpiValue, type ModuleDef, type WidgetSpec } from './types.ts';

/** The viewer's time zone and date range; every aggregate buckets dates in that zone (standards/ANALYTICS.md). */
export type Range = { tz: string; days: number; today: string; dates: string[] };
const DAY_MS = 86_400_000;
const LIVE = { deletedAt: null };

export function validTimeZone(value: string | null): string {
  if (!value) return 'UTC';
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return value;
  } catch {
    return 'UTC';
  }
}

/** The last `days` dates (YYYY-MM-DD) ending today in `tz`, oldest first. */
export function rangeFor(tz: string, days: number, now = new Date()): Range {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const end = Date.parse(`${today}T00:00:00Z`);
  const dates = Array.from({ length: days }, (_, i) => new Date(end - (days - 1 - i) * DAY_MS).toISOString().slice(0, 10));
  return { tz, days, today, dates };
}

/** Turns declarative filters into a MongoDB query. `$today` becomes the viewer's date. */
export function compileWhere(filters: readonly Filter[] = [], range?: Range): Record<string, unknown> {
  const query: Record<string, Record<string, unknown>> = {};
  for (const filter of filters) {
    const value = filter.value === '$today' ? (range?.today ?? new Date().toISOString().slice(0, 10)) : filter.value;
    const operator = { eq: '$eq', ne: '$ne', in: '$in', nin: '$nin', lte: '$lte', gte: '$gte' }[filter.op];
    query[filter.field] = { ...query[filter.field], [operator]: value };
  }
  return { ...LIVE, ...query };
}

export async function kpiValue(collection: Collection<RecordDoc>, module: ModuleDef, spec: KpiSpec, range: Range): Promise<KpiValue> {
  const currency = module.fields.find((field) => field.key === spec.field)?.currency;
  const base = { id: spec.id, label: spec.label, format: spec.format, hint: spec.hint, ...(currency ? { currency } : {}) };
  if (spec.kind === 'count') return { ...base, value: await collection.countDocuments(compileWhere(spec.where, range)) };
  if (spec.kind === 'ratio') {
    const [part, whole] = await Promise.all([collection.countDocuments(compileWhere(spec.where, range)), collection.countDocuments(compileWhere(spec.of, range))]);
    return { ...base, value: whole ? part / whole : null };
  }
  const [row] = await collection.aggregate<{ total: number }>([
    { $match: compileWhere(spec.where, range) },
    { $group: { _id: null, total: { $sum: { $ifNull: [`$${spec.field}`, 0] } } } },
  ]).toArray();
  return { ...base, value: row?.total ?? 0 };
}

/** Records per day over the range; datetime fields are bucketed in the viewer's time zone, date fields used as stored. */
export async function trendCounts(collection: Collection<RecordDoc>, field: string, isDateString: boolean, range: Range): Promise<number[]> {
  const first = range.dates[0] ?? range.today;
  const match = isDateString ? { [field]: { $gte: first, $lte: range.today } } : { [field]: { $gte: new Date(Date.parse(`${first}T00:00:00Z`) - DAY_MS) } };
  const day = isDateString ? `$${field}` : { $dateToString: { format: '%Y-%m-%d', date: `$${field}`, timezone: range.tz } };
  const rows = await collection.aggregate<{ _id: string; count: number }>([
    { $match: { ...LIVE, ...match } },
    { $group: { _id: day, count: { $sum: 1 } } },
  ]).toArray();
  const counts = new Map(rows.map((row) => [row._id, row.count]));
  return range.dates.map((date) => counts.get(date) ?? 0);
}

async function groupChart(collection: Collection<RecordDoc>, module: ModuleDef, spec: WidgetSpec): Promise<ChartSpec> {
  const field = module.fields.find((item) => item.key === spec.field);
  const sumField = module.fields.find((item) => item.key === spec.sumField);
  const pipeline: Document[] = [{ $match: LIVE }];
  if (field?.type === 'multiselect' || field?.type === 'tags') pipeline.push({ $unwind: `$${spec.field}` });
  pipeline.push({ $group: { _id: `$${spec.field}`, value: { $sum: sumField ? { $ifNull: [`$${sumField.key}`, 0] } : 1 } } });
  const rows = await collection.aggregate<{ _id: unknown; value: number }>(pipeline).toArray();
  const values = new Map(rows.map((row) => [typeof row._id === 'string' ? row._id : '', row.value]));
  // Options keep their defined order (pipeline stages stay in sequence); unknown values follow, then "Not set".
  const keys = [...(field?.options ?? []).map((option) => option.value), ...[...values.keys()].filter((key) => key && !field?.options?.some((o) => o.value === key))];
  if (values.get('')) keys.push('');
  const labelOf = (key: string) => {
    if (!key) return 'Not set';
    return field ? optionLabel(field, key) : key;
  };
  return {
    id: spec.id, title: spec.title, description: spec.description, type: spec.chart, axis: 'category',
    labels: keys.map(labelOf),
    series: [{ key: spec.id, label: sumField ? sumField.label : module.name, data: keys.map((key) => values.get(key) ?? 0) }],
    format: sumField?.type === 'currency' ? 'currency' : 'number', ...(sumField?.currency ? { currency: sumField.currency } : {}),
  };
}

export async function widgetChart(collection: Collection<RecordDoc>, module: ModuleDef, spec: WidgetSpec, range: Range): Promise<ChartSpec> {
  if (spec.kind === 'group') return groupChart(collection, module, spec);
  const field = module.fields.find((item) => item.key === spec.field);
  const data = await trendCounts(collection, spec.field, field?.type === 'date', range);
  return {
    id: spec.id, title: spec.title, description: `${spec.description} Last ${range.days} days.`, type: 'line', axis: 'date',
    labels: range.dates, series: [{ key: spec.id, label: module.name, data }], format: 'number',
  };
}

/** Widgets for an app's module: the built-in ones plus a chart for every custom choice field the app added. */
export function widgetsFor(module: ModuleDef, builtIn: readonly WidgetSpec[]): WidgetSpec[] {
  const custom = module.fields.filter((field) => field.custom && (field.type === 'select' || field.type === 'multiselect'));
  return [
    ...builtIn.filter((widget) => widget.module === module.id),
    ...custom.map((field): WidgetSpec => ({
      id: `custom-${module.id}-${field.key}`, title: `${module.name} by ${field.label.toLowerCase()}`, module: module.id, kind: 'group',
      field: field.key, chart: 'bar', description: `Custom field added for this app.`,
    })),
  ];
}
