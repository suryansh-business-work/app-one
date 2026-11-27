import { PLATFORM_INTEGRATIONS } from './platform.ts';
import { SERVICE_INTEGRATIONS } from './services.ts';
import type { IntegrationDef, Scope } from './types.ts';

export * from './types.ts';

/** Every integration the portal knows. Add a definition here (and optionally a tester) to support a new service. */
export const CATALOG: readonly IntegrationDef[] = [...PLATFORM_INTEGRATIONS, ...SERVICE_INTEGRATIONS];

export function getDef(id: string): IntegrationDef | undefined {
  return CATALOG.find((def) => def.id === id);
}

export function catalogFor(scope: Scope): IntegrationDef[] {
  return CATALOG.filter((def) => def.scopes.includes(scope));
}
