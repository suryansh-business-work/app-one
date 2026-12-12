/** Shapes of the integrations API (portals/integrations/server/src/routes.rs). */

export type CategoryId = 'whatsapp' | 'sms' | 'voice' | 'email' | 'social' | 'maps' | 'chat';
export type AuthKind = 'key' | 'oauth' | 'none';

export type Category = { id: CategoryId; name: string; summary: string };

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
  color: string;
  icon: string | null;
  monogram?: string;
  auth: AuthKind;
  summary: string;
  docs: string;
  fields: ProviderField[];
  setup?: string[];
};

export type Registry = { redirectPath: string; redirectUri: string; categories: Category[]; providers: Provider[] };

export type ConnectionStatus = 'connected' | 'needs-authorization' | 'error';

export type Connection = {
  id: string;
  provider: string;
  name: string;
  config: Record<string, string>;
  secretKeys: string[];
  portals: string[];
  isDefault: boolean;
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

export type MapConfig =
  | { kind: 'google'; key: string; mapId: string }
  | { kind: 'leaflet'; tileUrl: string; attribution: string }
  | { kind: 'mapbox'; token: string; style: string };
