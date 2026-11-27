/** Parsers for store report files. Kept free of I/O so they can be unit-tested. */

/** App Store Connect product types counted as first-time downloads, and as updates. */
const IOS_DOWNLOAD_TYPES = new Set(['1', '1F', '1T', 'F1', '1E', '1EP', '1EU']);
const IOS_UPDATE_TYPES = new Set(['7', '7F', '7T', 'F7']);

export type IosDailyUnits = { downloads: number; updates: number };

/** Sums downloads and updates for one app from an App Store Connect daily SALES SUMMARY report (tab-separated). */
export function parseIosSalesReport(tsv: string, appleId: string): IosDailyUnits {
  const [headerLine, ...lines] = tsv.split(/\r?\n/).filter((line) => line.trim() !== '');
  const header = (headerLine ?? '').split('\t');
  const col = (name: string) => header.indexOf(name);
  const idCol = col('Apple Identifier');
  const unitsCol = col('Units');
  const typeCol = col('Product Type Identifier');
  const result: IosDailyUnits = { downloads: 0, updates: 0 };
  if (idCol < 0 || unitsCol < 0 || typeCol < 0) return result;
  for (const line of lines) {
    const cells = line.split('\t');
    if (cells[idCol]?.trim() !== appleId) continue;
    const units = Number(cells[unitsCol]) || 0;
    const type = cells[typeCol]?.trim() ?? '';
    if (IOS_DOWNLOAD_TYPES.has(type)) result.downloads += units;
    else if (IOS_UPDATE_TYPES.has(type)) result.updates += units;
  }
  return result;
}

export type AndroidDailyInstalls = { date: string; installs: number; uninstalls: number; activeDevices: number | null };

/** Decodes Play Console report files, which are UTF-16LE with a byte order mark, or UTF-8. */
export function decodeReport(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString('utf16le');
  return bytes.toString('utf8').replace(/^﻿/, '');
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) {
      cells.push(current);
      current = '';
    } else current += char;
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

/** Parses a Play Console monthly installs overview CSV. Column names have changed over time, so several are accepted. */
export function parsePlayInstallsCsv(csv: string): AndroidDailyInstalls[] {
  const [headerLine, ...lines] = csv.split(/\r?\n/).filter((line) => line.trim() !== '');
  const header = splitCsvLine(headerLine ?? '');
  const find = (...names: string[]) => header.findIndex((cell) => names.includes(cell));
  const dateCol = find('Date');
  const installsCol = find('Daily Device Installs', 'Install events', 'Daily User Installs');
  const uninstallsCol = find('Daily Device Uninstalls', 'Uninstall events', 'Daily User Uninstalls');
  const activeCol = find('Active Device Installs', 'Total User Installs');
  if (dateCol < 0 || installsCol < 0) return [];
  return lines.map((line) => {
    const cells = splitCsvLine(line);
    return {
      date: cells[dateCol] ?? '',
      installs: Number(cells[installsCol]) || 0,
      uninstalls: uninstallsCol >= 0 ? Number(cells[uninstallsCol]) || 0 : 0,
      activeDevices: activeCol >= 0 ? Number(cells[activeCol]) || 0 : null,
    };
  }).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date));
}
