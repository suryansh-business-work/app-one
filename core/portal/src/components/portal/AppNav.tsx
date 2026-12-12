import SpaceDashboard from '@mui/icons-material/SpaceDashboardOutlined';
import { alpha, List, ListItemButton, ListItemIcon, ListItemText, Tooltip, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import type { ProjectConfig } from '../../../server/projectConfig.ts';
import { PORTALS, portalPath } from '../../../server/portals/registry.ts';
import { useApi } from '../../api.ts';
import { accent } from '../../theme.ts';
import { PortalIcon } from './icons.tsx';

const PROJECT_PATH = /^\/projects\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(\/|$)/;

/** Sidebar section shown inside a project: the app overview and every portal from the registry. */
export function AppNav({ full, onNavigate }: Readonly<{ full: boolean; onNavigate?: () => void }>) {
  const { pathname } = useLocation();
  const projectId = PROJECT_PATH.exec(pathname)?.[1] ?? null;
  const { data } = useApi<ProjectConfig>(projectId ? `/projects/${projectId}/config` : null);
  if (!projectId) return null;

  const items: Array<{ to: string; label: string; icon: ReactNode; active: boolean }> = [
    { to: `/projects/${projectId}`, label: 'App overview', icon: <SpaceDashboard />, active: pathname === `/projects/${projectId}` },
    ...PORTALS.map((portal) => {
      const to = portalPath(projectId, portal.id);
      return { to, label: portal.name, icon: <PortalIcon icon={portal.icon} />, active: pathname.startsWith(to) };
    }),
  ];

  return (
    <>
      {full && <Typography variant="overline" color="text.secondary" noWrap sx={{ mt: 2, px: 1, lineHeight: 2 }} title={data?.project.displayName}>{data?.project.displayName ?? 'App'}</Typography>}
      <List component="nav" aria-label="App portals" sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, mt: full ? 0 : 1.5, pt: full ? 0 : 1.5, borderTop: full ? 0 : 1, borderColor: 'divider' }}>
        {items.map((item) => {
          const button = (
            <ListItemButton
              key={item.to} component={Link} to={item.to} onClick={onNavigate} aria-current={item.active ? 'page' : undefined} aria-label={full ? undefined : item.label}
              sx={{
                borderRadius: 1, border: 1, justifyContent: full ? 'flex-start' : 'center', px: full ? 1.25 : 1, py: 0.6, minHeight: 36,
                borderColor: item.active ? alpha(accent.main, 0.55) : 'transparent',
                background: item.active ? `linear-gradient(90deg, ${alpha(accent.main, 0.38)} 0%, ${alpha(accent.dark, 0.12)} 100%)` : 'transparent',
              }}
            >
              <ListItemIcon sx={{ minWidth: full ? 32 : 0, '& svg': { fontSize: 20 }, color: item.active ? 'text.primary' : 'text.secondary' }}>{item.icon}</ListItemIcon>
              {full && <ListItemText primary={item.label} slotProps={{ primary: { sx: { fontWeight: item.active ? 600 : 500, fontSize: 13.5 } } }} />}
            </ListItemButton>
          );
          return full ? button : <Tooltip key={item.to} title={item.label} placement="right">{button}</Tooltip>;
        })}
      </List>
    </>
  );
}
