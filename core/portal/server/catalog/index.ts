import { ACCOUNT_INTEGRATIONS } from './accounts.ts';
import { AI_INTEGRATIONS } from './ai.ts';
import { ANALYTICS_INTEGRATIONS } from './analytics.ts';
import { COMMUNICATION_INTEGRATIONS } from './communications.ts';
import { GROUPS } from './groups.ts';
import { PLATFORM_INTEGRATIONS } from './platform.ts';
import { MAP_INTEGRATIONS, SERVICE_INTEGRATIONS } from './services.ts';
import { STORAGE_INTEGRATIONS } from './storage.ts';
import type { IntegrationDef, Scope, SlotId } from './types.ts';

export * from './types.ts';
export * from './groups.ts';
export { ANTHROPIC_DEFAULT_MODEL } from './ai.ts';

const ALL: IntegrationDef[] = [
  ...PLATFORM_INTEGRATIONS, ...SERVICE_INTEGRATIONS, ...MAP_INTEGRATIONS, ...STORAGE_INTEGRATIONS, ...COMMUNICATION_INTEGRATIONS,
  ...ACCOUNT_INTEGRATIONS, ...ANALYTICS_INTEGRATIONS, ...AI_INTEGRATIONS,
];
const SLOT_ORDER = new Map<SlotId, number>(GROUPS.flatMap((group) => group.slots).map((slot, index) => [slot.id, index]));

/**
 * Every integration the portal knows, in tab order: by group and slot (GROUPS), then as listed in each file. Add a
 * definition (and a tester in testers.ts) to support a new service.
 */
export const CATALOG: readonly IntegrationDef[] = ALL
  .map((def, index) => ({ def, index }))
  .sort((a, b) => (SLOT_ORDER.get(a.def.slot) ?? 99) - (SLOT_ORDER.get(b.def.slot) ?? 99) || a.index - b.index)
  .map(({ def }) => def);

export function getDef(id: string): IntegrationDef | undefined {
  return CATALOG.find((def) => def.id === id);
}

export function catalogFor(scope: Scope): IntegrationDef[] {
  return CATALOG.filter((def) => def.scopes.includes(scope));
}

/** Integrations of one slot in a scope, in catalog order. */
export function slotMembers(slot: SlotId, scope: Scope): IntegrationDef[] {
  return CATALOG.filter((def) => def.slot === slot && def.scopes.includes(scope));
}
