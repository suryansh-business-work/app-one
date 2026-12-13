import type { EnvKey, IntegrationDef, Scope } from '../../../server/catalog/index.ts';
import type { EnvView, IntegrationState } from '../../../server/integrations.ts';
import { api } from '../../api.ts';

export type Target = { scope: Scope; appId?: string };

export function basePath(target: Target, id: string): string {
  return target.scope === 'app' ? `/projects/${target.appId}/integrations/${id}` : `/integrations/${id}`;
}

export const ENV_LABEL: Record<EnvKey, string> = { staging: 'Staging', production: 'Production', shared: 'All environments' };

/** /integrations or /projects/:id/integrations. */
export function scopePath(target: Target): string {
  return target.scope === 'app' ? `/projects/${target.appId}/integrations` : '/integrations';
}

export type { SlotUse } from '../../../server/integrations.ts';
export type { TestRunView } from '../../../server/testLog.ts';
export type { ImportResult } from '../../../server/integrationFiles.ts';
export type { TransferFile } from '../../../server/integrationTransfer.ts';

export function testIntegration(target: Target, id: string, env: EnvKey, inputs: Record<string, string> = {}): Promise<IntegrationState> {
  return api<IntegrationState>(`${basePath(target, id)}/env/${env}/test`, { method: 'POST', body: inputs });
}

/** The settings an environment actually uses: its own, or (for apps that inherit) the global ones. */
export function effectiveEnv(state: IntegrationState, env: EnvKey): { view: EnvView | undefined; source: 'own' | 'global' | 'none' } {
  const own = state.envs[env];
  if (state.scope === 'global') return { view: own, source: own?.configured ? 'own' : 'none' };
  const global = state.global?.envs[env];
  if (state.mode === 'override' && own?.configured) return { view: own, source: 'own' };
  if (global?.configured && state.global?.enabled) return { view: global, source: 'global' };
  return { view: own, source: 'none' };
}

/** Default form values: saved values, else catalog defaults (app overrides start blank so they inherit). */
export function initialValues(def: IntegrationDef, fields: IntegrationDef['fields'], view: EnvView | undefined, override: boolean): Record<string, string> {
  return Object.fromEntries(fields.map((field) => {
    if (field.type === 'secret' || field.type === 'multiline-secret') return [field.key, ''];
    const saved = view?.values[field.key];
    if (saved !== undefined) return [field.key, saved];
    if (override) return [field.key, field.type === 'records' ? '[]' : ''];
    return [field.key, field.defaultValue ?? ''];
  }));
}
