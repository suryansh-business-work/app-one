import type { Days } from '../shared/api.ts';
import { t } from '../shared/texts.ts';
import { clockTime } from '../shared/time.ts';

const COLUMNS = ['day', 'status', 'name', 'worked', 'target', 'active', 'away', 'idle', 'activity'] as const;

/** A cell for a spreadsheet. A text that looks like a formula gets a quote in front, so no program runs it. */
const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

/** The days of a month or week as a CSV file that spreadsheets open with the right letters. */
export function daysFile({ days }: Days): string {
  const rows = days.map(({ day, status, name, workedMs, targetMs, activeMs, offComputerMs, idleMs, activity }) => [
    day, t(`time.status.${status}`), name ?? '', ...[workedMs, targetMs, activeMs, offComputerMs, idleMs].map(clockTime), String(activity ?? ''),
  ]);
  return `\uFEFF${[COLUMNS.map((column) => t(`time.csv.${column}`)), ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}
