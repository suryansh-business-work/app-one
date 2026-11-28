import { envKeysFor, getDef } from '../catalog/index.ts';
import type { EnvView, IntegrationState } from '../integrations.ts';

export type HealthStatus = 'healthy' | 'warning' | 'failing' | 'unverified' | 'off';
export type IntegrationHealth = { id: string; name: string; status: HealthStatus; detail: string };

/** The settings an app environment actually uses: its own override, or the global settings it inherits. */
function effective(state: IntegrationState, env: keyof IntegrationState['envs']): EnvView | null {
  const own = state.envs[env];
  if (state.mode === 'override' && own?.configured) return own;
  const global = state.global?.envs[env];
  return global?.configured && state.global?.enabled ? global : null;
}

/**
 * One status per integration from its last connection tests: failing if any environment failed, warning if any warned,
 * healthy only when every environment is configured and passed, otherwise unverified (not set up or not tested).
 */
export function integrationHealth(states: readonly IntegrationState[], ids: readonly string[]): IntegrationHealth[] {
  return ids.flatMap((id): IntegrationHealth[] => {
    const def = getDef(id);
    const state = states.find((item) => item.id === id);
    if (!def || !state) return [];
    if (!state.enabled) return [{ id, name: def.name, status: 'off', detail: 'Not enabled for this app' }];
    const views = envKeysFor(def).map((env) => effective(state, env));
    const levels = views.map((view) => view?.lastTest?.level ?? null);
    let status: HealthStatus = 'unverified';
    let detail = 'Configured, not tested';
    if (views.some((view) => !view)) detail = 'Missing settings for an environment';
    if (levels.includes('error')) [status, detail] = ['failing', 'A connection test failed'];
    else if (levels.includes('warning')) [status, detail] = ['warning', 'A connection test returned a warning'];
    else if (levels.every((level) => level === 'success')) [status, detail] = ['healthy', 'Every environment passed its connection test'];
    return [{ id, name: def.name, status, detail }];
  });
}

export const HEALTH_SERIES: ReadonlyArray<{ key: Exclude<HealthStatus, 'off'>; label: string }> = [
  { key: 'healthy', label: 'Healthy' },
  { key: 'warning', label: 'Warning' },
  { key: 'failing', label: 'Failing' },
  { key: 'unverified', label: 'Not verified' },
];
