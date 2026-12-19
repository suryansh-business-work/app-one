import { canManage, useApi, usePortal } from '@dashapp/platform-ui';
import { analyticsApi } from './api.ts';

/** What somebody may do with the tracking data, beyond looking at reports. */
export type Right = 'people' | 'export' | 'settings' | 'delete';

export const RIGHTS: Record<Right, string> = {
  people: 'Look at single people, their visits and events',
  export: 'Download events, visits and dashboards',
  settings: 'Change the tracking settings and rules',
  delete: 'Delete somebody’s tracking data',
};

/** Whether the viewer holds a right: owners and admins hold them all, a member only with a grant. */
export function useRight(right: Right): boolean {
  const { org, session } = usePortal();
  const manages = canManage(session, org);
  const mine = useApi<{ rights: string[] }>(manages ? null : analyticsApi(org.slug, 'my-rights'));
  return manages || (mine.data?.rights.includes(right) ?? false);
}
