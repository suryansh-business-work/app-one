import { useContext } from 'react';
import { PortalContext } from '../context.ts';

/** Anything thrown, as an Error (a rejected fetch may throw a string). */
export const asError = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)));

/** The open organization when there is one (hooks that also work outside a portal page). */
export function useOrgSlug(org?: string): string | null {
  const context = useContext(PortalContext);
  return org ?? context?.org.slug ?? null;
}
