import { ANALYTICS_PORTAL } from './defs/analytics.ts';
import { COMMUNICATION_PORTAL } from './defs/communication.ts';
import { CRM_PORTAL } from './defs/crm.ts';
import { MARKETING_PORTAL } from './defs/marketing.ts';
import { TECH_PORTAL } from './defs/tech.ts';
import type { ModuleDef, PortalDef } from './types.ts';

export * from './types.ts';

/**
 * Every portal an app gets. Add a definition here to give every app a new portal: routes, navigation, the database,
 * collections, forms, tables, boards, KPIs and charts all follow from the data.
 */
export const PORTALS: readonly PortalDef[] = [CRM_PORTAL, TECH_PORTAL, MARKETING_PORTAL, COMMUNICATION_PORTAL, ANALYTICS_PORTAL];

export function getPortal(id: string): PortalDef | undefined {
  return PORTALS.find((portal) => portal.id === id);
}

export function getModule(portal: PortalDef, id: string): ModuleDef | undefined {
  return portal.modules.find((module) => module.id === id);
}

/** The browser path of a portal page: /projects/<project id>/portal/<portal id>. */
export function portalPath(projectId: string, portalId: string, section?: string): string {
  return `/projects/${projectId}/portal/${portalId}${section && section !== 'overview' ? `?tab=${section}` : ''}`;
}
