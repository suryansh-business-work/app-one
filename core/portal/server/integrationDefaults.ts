/**
 * Default and Active rules, as pure functions over the integrations of one slot in one scope (global, or one app):
 *
 * - Active is the on/off switch (stored as `enabled`). Default is exclusive: one per slot and scope.
 * - Making an integration the default also makes it active and clears the other defaults in the slot.
 * - Activating an integration in a slot that has no default makes it the default.
 * - Turning the default off keeps it the default, so nothing in the slot is used until it is turned on again.
 * - The integration in use is the default that is also active.
 */

export type SlotMember = {
  id: string;
  enabled: boolean;
  isDefault: boolean;
  /** When the setting was first saved (ms), used to pick the oldest during repairs. */
  since: number;
};

export type SlotStatus = 'in-use' | 'default-off' | 'none';

/** Final default flags after `id` is made the default (it also becomes active). */
export function makeDefault(members: readonly SlotMember[], id: string): SlotMember[] {
  const list = members.some((member) => member.id === id) ? members : [...members, { id, enabled: true, isDefault: true, since: Date.now() }];
  return list.map((member) => (member.id === id ? { ...member, enabled: true, isDefault: true } : { ...member, isDefault: false }));
}

/** Whether activating `id` should make it the default: only when no other integration in the slot is the default. */
export function becomesDefaultOnEnable(members: readonly SlotMember[], id: string): boolean {
  return !members.some((member) => member.id !== id && member.isDefault);
}

/** The integration in use: the default when it is active. */
export function inUseOf(members: readonly SlotMember[]): string | null {
  return members.find((member) => member.isDefault && member.enabled)?.id ?? null;
}

export function slotStatus(members: readonly SlotMember[]): SlotStatus {
  const chosen = members.find((member) => member.isDefault);
  if (!chosen) return 'none';
  return chosen.enabled ? 'in-use' : 'default-off';
}

/**
 * Repairs a slot after a migration or an import: with several defaults only the oldest stays; with none, the oldest
 * active integration becomes the default. `order` breaks ties (catalog order). Returns the ids whose flag changes.
 */
export function repairSlot(members: readonly SlotMember[], order: readonly string[] = []): { set: string | null; clear: string[] } {
  const rank = (member: SlotMember) => [member.since, order.indexOf(member.id) === -1 ? Number.MAX_SAFE_INTEGER : order.indexOf(member.id)] as const;
  const oldest = (list: readonly SlotMember[]) => [...list].sort((a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1] - rank(b)[1])[0] ?? null;
  const defaults = members.filter((member) => member.isDefault);
  if (defaults.length > 1) {
    const keep = oldest(defaults);
    return { set: null, clear: defaults.filter((member) => member !== keep).map((member) => member.id) };
  }
  if (defaults.length === 0) {
    const first = oldest(members.filter((member) => member.enabled));
    return { set: first?.id ?? null, clear: [] };
  }
  return { set: null, clear: [] };
}
