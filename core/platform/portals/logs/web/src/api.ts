/** The Logs portal's own API (monitoring figures, importing logs) and the shapes it answers with. */
import { orgApi, request, type Tone } from '@dashapp/platform-ui';

export type Named = { name: string; count: number };
export type Monitoring = {
  days: number;
  from: string;
  to: string;
  telemetry: {
    total: number;
    byLevel: Record<string, number>;
    productionErrors: number;
    perDay: Array<{ day: string; error: number; warn: number; info: number; debug: number }>;
    topErrors: Array<{ summary: string; errorName: string; page: string; count: number; lastSeen: string; id: string }>;
    errors: { current: number; previous: number; ratio: number | null };
  };
  messages: Array<{ channel: string; total: number; sent: number; delivered: number; failed: number; rate: number | null }>;
  payments: { total: number; captured: number; capturedAmount: number; failed: number; refunded: number; successRate: number | null };
  blocked: { enforced: number; monitored: number; topRules: Named[] };
  events: { total: number; bySource: Named[] };
  alerts: Array<{ id: string; name: string; pattern: string; severity: string; matched: number }>;
};

export const monitoringPath = (org: string, days: number) => `${orgApi(org)}/monitoring?days=${days}`;
export const importLogs = (org: string, logs: Record<string, unknown>[]) =>
  request<{ created: number; skipped: number }>(`${orgApi(org)}/telemetry/import`, { method: 'POST', body: { dashapp_logs_export: 1, logs } });

const LEVEL_TONE: Record<string, Tone> = { error: 'bad', warn: 'warn', info: 'info', debug: 'neutral' };
const ENV_TONE: Record<string, Tone> = { production: 'bad', staging: 'warn', development: 'neutral' };
const STATUS_TONE: Record<string, Tone> = {
  delivered: 'good', read: 'good', sent: 'info', queued: 'neutral', bounced: 'bad', failed: 'bad',
  captured: 'good', authorized: 'info', created: 'neutral', refunded: 'warn', 'partially-refunded': 'warn', disputed: 'bad',
};

/** The colour of a log's level, environment or status chip. */
export function tone(field: string, value: string): Tone | undefined {
  if (field === 'level') return LEVEL_TONE[value];
  if (field === 'environment') return ENV_TONE[value];
  if (field === 'status') return STATUS_TONE[value];
  if (field === 'mode') return value === 'enforce' ? 'bad' : 'warn';
  return undefined;
}

export const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The `?log=<id>` of the address: the log open in the explorer. */
export function openLogId(search = window.location.search): string | null {
  return new URLSearchParams(search).get('log');
}
