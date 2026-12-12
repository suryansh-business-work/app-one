import { createContext, useContext } from 'react';
import type { PortalDefinition, Session, SessionOrg } from './types.ts';

export type PortalContextValue = { definition: PortalDefinition; session: Session; org: SessionOrg };

export const PortalContext = createContext<PortalContextValue | null>(null);

/** The portal definition, the signed-in session and the open organization. */
export function usePortal(): PortalContextValue {
  const value = useContext(PortalContext);
  if (!value) throw new Error('usePortal must be used inside an organization page');
  return value;
}

/** Org owners and admins (and platform admins) see the members section. */
export function canManage(session: Session, org: SessionOrg): boolean {
  return session.user.admin || org.role === 'owner' || org.role === 'admin';
}

/** Path of a section in an organization; the overview is the organization's root. */
export function sectionPath(org: string, section: string | undefined): string {
  const base = `/o/${encodeURIComponent(org)}`;
  return section && section !== 'overview' ? `${base}/${encodeURIComponent(section)}` : base;
}
