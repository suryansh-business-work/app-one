import SpaceDashboard from '@mui/icons-material/SpaceDashboardOutlined';
import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import type { ProjectConfig } from '../../../server/projectConfig.ts';
import { PORTALS, portalPath } from '../../../server/portals/registry.ts';
import { useApi } from '../../api.ts';
import { PortalIcon } from './icons.tsx';

const PROJECT_PATH = /^\/projects\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/|$)/;

/** The project a path is inside (`/projects/<uuid>/…`), or null. */
export function projectIdOf(pathname: string): string | null {
  return PROJECT_PATH.exec(pathname)?.[1] ?? null;
}

export type AppNavItem = { to: string; label: string; icon: ReactNode; active: boolean };

/** Menu inside a project: the app overview and every portal from the registry, with the project's name. */
export function useAppNav(): { projectId: string | null; name: string; items: AppNavItem[] } {
  const { pathname } = useLocation();
  const projectId = projectIdOf(pathname);
  const { data } = useApi<ProjectConfig>(projectId ? `/projects/${projectId}/config` : null);
  if (!projectId) return { projectId: null, name: '', items: [] };
  return {
    projectId,
    name: data?.project.displayName ?? 'App',
    items: [
      { to: `/projects/${projectId}`, label: 'App overview', icon: <SpaceDashboard />, active: pathname === `/projects/${projectId}` },
      ...PORTALS.map((portal) => {
        const to = portalPath(projectId, portal.id);
        return { to, label: portal.name, icon: <PortalIcon icon={portal.icon} />, active: pathname.startsWith(to) };
      }),
    ],
  };
}
