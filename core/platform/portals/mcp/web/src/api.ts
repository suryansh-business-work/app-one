/** The MCP portal's API, as its pages use it. */
import { orgApi, request, withQuery } from '@dashapp/platform-ui';

export type ConnectPortal = { id: string; name: string; summary: string; url: string; problem: string | null };
export type ConnectInfo = { portals: ConnectPortal[]; readOnly: boolean; days: number[] };

export type Connection = {
  id: string; name: string; kind: 'app' | 'token'; person: string; portals: string[]; access: 'read' | 'write';
  status: 'active' | 'expired' | 'revoked'; expiresAt: string | null; returnsTo?: string | null; endedBy?: string | null; endedWhy?: string | null;
  createdAt: string; lastUsedAt: string | null; mine: boolean;
};
export type ConnectionPage = { items: Connection[]; total: number; all: boolean };

export type Schema = {
  type?: string | string[]; description?: string; enum?: unknown[]; properties?: Record<string, Schema>; required?: string[];
  items?: Schema; anyOf?: Schema[]; default?: unknown; $ref?: string; $defs?: Record<string, Schema>;
};
export type Tool = { name: string; description: string; inputSchema: Schema; kind: 'read' | 'write' | 'confirm'; managers: boolean; generic: boolean };
export type ToolList = { common: Tool[]; portals: Array<{ id: string; name: string; tools: Tool[]; at: string | null }> };

export type Call = {
  id: string; at: string; portal: string; person: string; client: string | null; connection: string | null; tool: string; kind: string | null;
  module: string | null; reason: string | null; error: string | null; ok: boolean; operator: boolean; ms: number;
};
export type CallPage = { items: Call[]; total: number; page: number; pageSize: number; all: boolean; keptDays: number };

type Count = { calls: number; failed: number; ms: number };
export type Named = Count & { name: string };
export type Usage = {
  days: number; total: Count & { people: number }; perDay: Array<Count & { day: string }>; tools: Array<Named & { portal: string }>;
  people: Named[]; portals: Named[]; clients: Named[]; all: boolean;
};

export type Rules = {
  enabled: boolean; readOnly: boolean; portals: string[] | null; blockedTools: string[]; who: 'admins' | 'everyone'; perHour: number;
  trustedHosts: string[]; version: number; savedBy: string | null; savedAt: string | null;
};

export type Asking = {
  app: { name: string; place: string }; portal: { id: string; name: string; summary: string }; person: { email: string; name: string };
  write: boolean; orgs: Array<{ slug: string; name: string; role: string; problem: string | null; readOnly: boolean }>; days: number;
};

/** A path of the portal's API with the filled parts of `query`. */
export function api(org: string, path: string, query: Record<string, string | number> = {}): string {
  const filled = Object.entries(query).filter(([, v]) => v !== '').map(([k, v]): [string, string] => [k, String(v)]);
  return withQuery(`${orgApi(org)}/mcp/${path}`, new URLSearchParams(filled).toString());
}

export const endConnection = (org: string, id: string) => request<Connection>(api(org, `connections/${encodeURIComponent(id)}/revoke`), { method: 'POST' });
export type NewToken = { name: string; portals: string[]; write: boolean; days: number };
export const makeToken = (org: string, body: NewToken) => request<{ connection: Connection; token: string }>(api(org, 'tokens'), { method: 'POST', body });
export const saveRules = (org: string, body: Omit<Rules, 'savedBy' | 'savedAt'>) => request<Rules>(api(org, 'settings'), { method: 'PUT', body });
export const decide = (body: { request: Record<string, string>; allow: boolean; org: string; write: boolean }) => request<{ redirect: string }>('/api/oauth/decision', { method: 'POST', body });

/** The name of a portal, or its id when the list does not have it. */
export const portalName = (portals: ReadonlyArray<{ id: string; name: string }> | undefined, id: string) => portals?.find((p) => p.id === id)?.name ?? id;
