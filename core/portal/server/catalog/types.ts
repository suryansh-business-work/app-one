/** Integration catalog types. Plain data only, so the browser and the server share one definition. */

export type Scope = 'global' | 'app';
export type Environment = 'staging' | 'production';
/** Store and build accounts are shared by all environments; everything else has separate staging and production settings. */
export type EnvKey = Environment | 'shared';
export const ENVIRONMENTS: readonly Environment[] = ['staging', 'production'];

/** Groups are the vertical tabs of the Integrations page; each holds one or more slots (sub-categories). See groups.ts. */
export type GroupId = 'storage' | 'stores' | 'code' | 'communications' | 'maps' | 'social' | 'domains' | 'analytics' | 'ai' | 'infrastructure';
/** A slot holds integrations that do the same job. Only one of them is the default per scope (global, or one app). */
export type SlotId =
  | 'storage' | 'app-store' | 'play-store' | 'app-builds' | 'code' | 'chat' | 'email' | 'sms' | 'otp' | 'whatsapp' | 'voice' | 'maps'
  | 'facebook' | 'instagram' | 'threads' | 'linkedin' | 'youtube' | 'x' | 'domains' | 'analytics' | 'ai' | 'database' | 'deploy' | 'dns-config';
export type SlotDef = { id: SlotId; name: string; summary: string };
export type GroupDef = { id: GroupId; name: string; summary: string; slots: SlotDef[] };

export type FieldType = 'text' | 'secret' | 'multiline-secret' | 'url' | 'email' | 'number' | 'boolean' | 'select' | 'records';

export type FieldSpec = {
  key: string;
  label: string;
  type: FieldType;
  help: string;
  required?: boolean;
  /** Regular expression source the value must match (when not empty). */
  pattern?: string;
  patternMessage?: string;
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
  defaultValue?: string;
  /** Environment variable written to the app's .env and GitHub environment. Omit for portal-only values. */
  envVar?: string;
  /** Safe to embed in web and mobile bundles; also exported as EXPO_PUBLIC_<envVar>. Never set on real secrets. */
  public?: boolean;
  /** Limit the field to one scope, for example a root domain that only makes sense globally. */
  scopes?: Scope[];
  /**
   * Used by the deployment pipeline only (for example an SSH key): synced to the GitHub environment but never written
   * to the app's local .env files or listed as a variable the app's code reads.
   */
  deployOnly?: boolean;
};

/** Fields an app's own code reads at runtime (deployment-only values are excluded). */
export function runtimeFields(def: IntegrationDef): FieldSpec[] {
  return def.fields.filter((field) => field.envVar && !field.deployOnly && (!field.scopes || field.scopes.includes('app')));
}

export type IntegrationDef = {
  id: string;
  name: string;
  /** The sub-category it belongs to; the group follows from GROUPS. */
  slot: SlotId;
  description: string;
  docsUrl: string;
  brand: { color: string; monogram: string };
  scopes: Scope[];
  envScoped: boolean;
  fields: FieldSpec[];
  /** Extra inputs a connection test needs, such as a recipient. Never stored. */
  testInputs?: FieldSpec[];
  /** Standard that requires this integration in every app, if any. */
  requiredBy?: string;
};

/** One DNS record managed for an app environment. */
export type DnsRecord = { type: 'A' | 'AAAA' | 'CNAME' | 'TXT' | 'MX'; name: string; content: string; proxied: boolean; priority?: number };

export function envKeysFor(def: IntegrationDef): EnvKey[] {
  return def.envScoped ? [...ENVIRONMENTS] : ['shared'];
}

export function fieldsFor(def: IntegrationDef, scope: Scope): FieldSpec[] {
  return def.fields.filter((field) => !field.scopes || field.scopes.includes(scope));
}

export function isSecret(field: FieldSpec): boolean {
  return field.type === 'secret' || field.type === 'multiline-secret';
}
