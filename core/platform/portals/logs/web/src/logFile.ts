/**
 * Reading and writing the telemetry backup file. Logs keep the id they were stored under (`logId`), which makes an
 * import idempotent: the same file loaded twice adds nothing the second time. Everything here is pure; the page only
 * adds the picker and the download.
 */
import type { PortalRecord } from '@dashapp/platform-ui';

/** Bumped only if the shape changes in a way an older file cannot satisfy. */
export const LOG_EXPORT_VERSION = 1;
/** The most logs one import call sends (the server's limit). */
export const IMPORT_BATCH = 500;

/** The values a log carries in the file: the telemetry fields, never the record's own bookkeeping. */
const KEYS = [
  'summary', 'level', 'environment', 'platform', 'app', 'page', 'component', 'url', 'host', 'errorName', 'message', 'stack', 'data',
  'userEmail', 'userName', 'deviceId', 'sessionId', 'ip', 'userAgent', 'appVersion', 'device', 'os', 'locale', 'timezone', 'network', 'occurredAt',
] as const;

export type LogEntry = Partial<Record<(typeof KEYS)[number] | 'logId', string>>;
export type LogFile = { dashapp_logs_export: number; level: string; exported_at: string; logs: LogEntry[] };

/** Logs as a file, built field by field: only text values, and the log's own id kept as `logId`. */
export function buildLogExport(rows: PortalRecord[], level: string, exportedAt: string): LogFile {
  return {
    dashapp_logs_export: LOG_EXPORT_VERSION,
    level: level || 'all',
    exported_at: exportedAt,
    logs: rows.map((row) => {
      const entry: LogEntry = {};
      for (const key of KEYS) {
        const value = row.values[key];
        if (typeof value === 'string' && value !== '') entry[key] = value;
      }
      entry.logId = typeof row.values.logId === 'string' && row.values.logId ? row.values.logId : row.id;
      if (!entry.occurredAt) entry.occurredAt = row.createdAt;
      return entry;
    }),
  };
}

/** `logs-error-2026-08-14.json`: what it is and the day it was taken. */
export const logExportFilename = (level: string, exportedAt: string): string => `logs-${level || 'all'}-${exportedAt.slice(0, 10)}.json`;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const filled = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

/**
 * A file the person picked, as logs to send, or the reason it cannot be. Anything unreadable is refused whole rather
 * than half-applied; only the fields the server cannot invent are demanded.
 */
export function parseLogImport(text: string): { logs: Record<string, unknown>[] } | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { error: 'That file is not valid JSON.' };
  }
  if (!isObject(parsed) || !Array.isArray(parsed.logs)) return { error: 'That file is not a logs export — it has no "logs" list.' };
  const version = parsed.dashapp_logs_export;
  if (typeof version === 'number' && version > LOG_EXPORT_VERSION) return { error: `That file was written by a newer version (${version}) of this page.` };
  const logs: Record<string, unknown>[] = [];
  for (const raw of parsed.logs) {
    if (!isObject(raw) || !filled(raw.app) || !filled(raw.level) || !filled(raw.page) || !filled(raw.component)) {
      return { error: 'One of the logs is missing its app, level, page or component, so nothing was imported.' };
    }
    logs.push(raw);
  }
  if (logs.length === 0) return { error: 'That file has no logs in it.' };
  return { logs };
}

/** Splits a list into parts of at most `size`. */
export function batches<T>(items: T[], size = IMPORT_BATCH): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The parsed-issue fields an app may attach in a log's structured data. */
export type IssueData = { kind?: string; code?: string; operation?: string; path?: string };

export function parseIssueData(data: unknown): IssueData {
  if (typeof data !== 'string' || !data) return {};
  try {
    const parsed: unknown = JSON.parse(data);
    if (!isObject(parsed)) return {};
    const pick = (k: string) => (typeof parsed[k] === 'string' ? (parsed[k] as string) : undefined);
    return { kind: pick('kind'), code: pick('code'), operation: pick('operation'), path: pick('path') ?? pick('gql_path') };
  } catch {
    return {};
  }
}
