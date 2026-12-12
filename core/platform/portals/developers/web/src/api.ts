/** The Developers portal's own API (keys and request figures) and the shapes it answers with. */
import { orgApi, request, type PortalRecord } from '@dashapp/platform-ui';

export type KeyInput = { name: string; client: string | null; scopes: string[]; expiresOn: string | null; notes: string };
export type Issued = { key: PortalRecord; secret: string };
export type Rotated = Issued & { previous: PortalRecord };

export type RequestStats = {
  from: string;
  to: string;
  total: number;
  failed: number;
  errorRate: number | null;
  avgMs: number | null;
  p95Ms: number | null;
  byOutcome: Array<{ outcome: string; count: number }>;
  perDay: Array<{ day: string; total: number; failed: number }>;
};

const keys = (org: string) => `${orgApi(org)}/keys`;

export const createKey = (org: string, body: KeyInput) => request<Issued>(keys(org), { method: 'POST', body });
export const rotateKey = (org: string, id: string) => request<Rotated>(`${keys(org)}/${encodeURIComponent(id)}/rotate`, { method: 'POST' });
export const revokeKey = (org: string, id: string) => request<{ key: PortalRecord }>(`${keys(org)}/${encodeURIComponent(id)}/revoke`, { method: 'POST' });
export const statsPath = (org: string, days: number) => `${orgApi(org)}/requests/stats?days=${days}`;

/** Today in the viewer's time zone, as YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
