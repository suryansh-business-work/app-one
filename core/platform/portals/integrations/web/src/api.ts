import { orgApi, request } from '@dashapp/platform-ui';
import type { Connection, MapConfig } from './types.ts';

export type ConnectionInput = {
  provider?: string;
  name: string;
  values: Record<string, string>;
  portals: string[];
  isDefault: boolean;
  version?: number;
};

export type SendInput = {
  to?: string;
  subject?: string;
  body?: string;
  template?: string;
  agent?: string;
  title?: string;
  mediaUrl?: string;
  link?: string;
};

export type Result = { ok: boolean; message: string; link?: string | null };

const base = (org: string) => `${orgApi(org)}/connections`;
const one = (org: string, id: string) => `${base(org)}/${encodeURIComponent(id)}`;

export const connectionsPath = base;
export const mapsPath = (org: string) => `${orgApi(org)}/maps`;

export const createConnection = (org: string, body: ConnectionInput) => request<Connection>(base(org), { method: 'POST', body });
export const updateConnection = (org: string, id: string, body: ConnectionInput) =>
  request<Connection>(one(org, id), { method: 'PUT', body });
export const deleteConnection = (org: string, id: string) => request<unknown>(one(org, id), { method: 'DELETE' });
export const testConnection = (org: string, id: string) => request<Result & { connection: Connection }>(`${one(org, id)}/test`, { method: 'POST' });
export const sendTest = (org: string, id: string, body: SendInput) => request<Result>(`${one(org, id)}/send`, { method: 'POST', body });

/** Starts the provider's consent screen; the browser comes back to this page. */
export async function authorize(org: string, id: string): Promise<void> {
  const { url } = await request<{ url: string }>(`${one(org, id)}/authorize`, { method: 'POST' });
  window.location.assign(url);
}

export type { MapConfig };
