/** Shapes of the integrations API (portals/integrations/server/src/routes.rs). */

export type CategoryId =
  | 'whatsapp'
  | 'sms'
  | 'voice'
  | 'email'
  | 'social'
  | 'maps'
  | 'chat'
  | 'storage'
  | 'store'
  | 'code'
  | 'domains'
  | 'analytics'
  | 'ai'
  | 'search'
  | 'verify';
export type AuthKind = 'key' | 'oauth' | 'none';

/** A tab: related slots, like Communications (team chat, email, SMS, WhatsApp, calls). */
export type Group = { id: string; name: string; summary: string; slots: string[] };
/** What one connection is used for. Each slot has at most one default, and only the default sends. */
export type Slot = { id: string; name: string; summary: string };

export type ProviderField = {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  help?: string;
  type?: 'url' | 'select' | 'number';
  options?: string[];
  default?: string;
  placeholder?: string;
  pattern?: string;
};

export type Provider = {
  id: string;
  name: string;
  category: CategoryId;
  /** The slot it fills; its category when absent. */
  slot?: string;
  color: string;
  icon: string | null;
  monogram?: string;
  auth: AuthKind;
  summary: string;
  docs: string;
  fields: ProviderField[];
  setup?: string[];
};

export type Registry = { redirectPath: string; redirectUri: string; groups: Group[]; slots: Slot[]; providers: Provider[] };

export const slotOf = (p: Provider): string => p.slot ?? p.category;

export type ConnectionStatus = 'connected' | 'needs-authorization' | 'error';

export type Connection = {
  id: string;
  provider: string;
  slot: string;
  name: string;
  config: Record<string, string>;
  secretKeys: string[];
  portals: string[];
  isDefault: boolean;
  /** Switched off, nothing sends through it, even as the default. */
  active: boolean;
  /** The default of its slot, switched on and working: what the portals use. */
  inUse: boolean;
  status: ConnectionStatus;
  statusMessage: string | null;
  account: Record<string, unknown> | null;
  tokenExpiresAt: number | null;
  lastTest: { ok: boolean; message: string; at: string | number | { $date: unknown } } | null;
  createdAt: number | null;
  version: number;
  readable: boolean;
};

export type ConnectionList = { connections: Connection[]; canManage: boolean };

/** One entry of the Test log. */
export type TestEntry = {
  id: string;
  createdAt: string;
  values: { connection: string; provider: string; result: 'passed' | 'failed'; message: string; durationMs: number; testedBy: string };
};

export type MapConfig =
  | { kind: 'google'; key: string; mapId: string }
  | { kind: 'leaflet'; tileUrl: string; attribution: string }
  | { kind: 'mapbox'; token: string; style: string };
