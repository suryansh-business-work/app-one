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
  | 'verify'
  | 'push';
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
  type?: 'url' | 'select' | 'number' | 'email' | 'phone' | 'host' | 'json';
  options?: string[];
  default?: string;
  placeholder?: string;
  pattern?: string;
};

/** What a provider can do besides sending: take incoming messages, report deliveries, list templates, tell its credit or calls, check codes. */
export type Ability = 'messages' | 'reports' | 'templates' | 'balance' | 'records' | 'code';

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
  can?: Ability[];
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
  notes?: string;
  /** The credit last read from the provider. */
  balance?: { amount: number; currency: string; low: boolean; at: number | null } | null;
  /** The WhatsApp templates last read from the provider. */
  templates?: { count: number; at: number | null; error: string | null } | null;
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

/** One thing to look at, worst first; `action` is the button that helps. */
export type AttentionItem = {
  connection: string;
  name: string;
  provider: string;
  slot: string;
  reason: string;
  level: 'error' | 'warning';
  text: string;
  action: 'on' | 'authorize' | 'test' | 'balance' | 'diagnostics';
  isDefault: boolean;
};

export type Check = { id: string; state: 'ok' | 'warn' | 'bad' | 'info'; label: string; detail: string; at?: string | null };

export type WebhookResult = 'handled' | 'unknown' | 'ignored' | 'off' | 'failed' | 'refused' | 'unreadable';

/** One post of a provider. Phone numbers and addresses are shortened, and the body is never shown. */
export type WebhookEntry = {
  id: string;
  at: number;
  signature: 'ok' | 'unchecked' | 'bad';
  result: WebhookResult;
  error: string;
  messages: number;
  reports: number;
  matched: number;
  unknown: number;
  size: number;
  /** How often the provider posted the same thing. */
  times: number;
  replays: number;
  items: { what: 'message' | 'report'; reference: string; state: string; who: string }[];
  replayable: boolean;
};

/** One request to a provider, without its keys, numbers or body. */
export type CallEntry = {
  id: string;
  purpose: string;
  method: string;
  host: string;
  path: string;
  error: string;
  status: number | null;
  millis: number;
  ok: boolean;
  at: number;
};

/** A phone call in the provider's own records. */
export type CallRecord = {
  id: string;
  from: string;
  to: string;
  direction: string;
  status: string;
  seconds: number;
  cost: number | null;
  currency: string;
  at: string;
};

export type MapConfig =
  | { kind: 'google'; key: string; mapId: string }
  | { kind: 'leaflet'; tileUrl: string; attribution: string }
  | { kind: 'mapbox'; token: string; style: string };
