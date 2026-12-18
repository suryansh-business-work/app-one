import { orgApi, request, uploadFile } from '@dashapp/platform-ui';
import type { Connection, ConnectionList, MapConfig } from './types.ts';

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

export type Result = { ok: boolean; message: string; link?: string | null; answer?: string | null };

/** What an import did. `secrets`: restored with the passphrase, left out of the file, or needing the passphrase. */
export type ImportResult = {
  created: number;
  updated: number;
  skipped: string[];
  secrets: 'restored' | 'left-out' | 'passphrase-needed';
  connections: Connection[];
};

export type IntegrationRequest = { title: string; group: string; website: string; details: string };

const base = (org: string) => `${orgApi(org)}/connections`;
const one = (org: string, id: string) => `${base(org)}/${encodeURIComponent(id)}`;

export const connectionsPath = base;
export const mapsPath = (org: string) => `${orgApi(org)}/maps`;

export const createConnection = (org: string, body: ConnectionInput) => request<Connection>(base(org), { method: 'POST', body });
export const updateConnection = (org: string, id: string, body: ConnectionInput) =>
  request<Connection>(one(org, id), { method: 'PUT', body });
export const deleteConnection = (org: string, id: string) => request<unknown>(one(org, id), { method: 'DELETE' });
/** Makes it the one its slot uses (and switches it on); the slot's previous default stops being default. */
export const makeDefault = (org: string, id: string) => request<ConnectionList>(`${one(org, id)}/default`, { method: 'PUT' });
export const setActive = (org: string, id: string, active: boolean) =>
  request<ConnectionList>(`${one(org, id)}/active`, { method: 'PUT', body: { active } });
export const testConnection = (org: string, id: string) => request<Result & { connection: Connection }>(`${one(org, id)}/test`, { method: 'POST' });
export const sendTest = (org: string, id: string, body: SendInput) => request<Result>(`${one(org, id)}/send`, { method: 'POST', body });

/** Where a provider posts incoming messages. `signed`: whether Meta's signature is checked (null for other providers). */
export type InboundAddress = { url: string; verifyToken: string | null; signed: boolean | null; lastAt: string | null };
export const inboundAddress = (org: string, id: string, renew: boolean) => request<InboundAddress>(`${one(org, id)}/inbound`, { method: 'POST', body: { renew } });

/** The download file: the named connections (all when empty), with their secrets sealed by the passphrase if given. */
export const exportConnections = (org: string, ids: string[], passphrase: string) =>
  request<unknown>(`${base(org)}/export`, { method: 'POST', body: { ids, passphrase } });
export const importConnections = (org: string, file: unknown, passphrase: string) =>
  request<ImportResult>(`${base(org)}/import`, { method: 'POST', body: { file, passphrase } });

/** Sends a file to a storage connection: up to this portal first (checked, 25 MB at most), then on to the provider. */
export async function uploadTo(org: string, id: string, file: File, folder: string, onProgress?: (fraction: number) => void) {
  const stored = await uploadFile(org, file, null, onProgress);
  return request<Result & { url?: string | null; path?: string }>(`${one(org, id)}/upload`, { method: 'POST', body: { fileId: stored.id, folder } });
}

export const requestIntegration = (org: string, body: IntegrationRequest) => request<unknown>(`${orgApi(org)}/requests`, { method: 'POST', body });

/** Starts the provider's consent screen; the browser comes back to this page. */
export async function authorize(org: string, id: string): Promise<void> {
  const { url } = await request<{ url: string }>(`${one(org, id)}/authorize`, { method: 'POST' });
  window.location.assign(url);
}

/** Saves `data` as a JSON file in the browser's downloads. */
export function downloadJson(name: string, data: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export type { MapConfig };
