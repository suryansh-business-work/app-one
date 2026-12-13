import AddCircleOutline from '@mui/icons-material/AddCircleOutlineOutlined';
import ChevronLeft from '@mui/icons-material/ChevronLeft';
import ChevronRight from '@mui/icons-material/ChevronRight';
import Dashboard from '@mui/icons-material/DashboardOutlined';
import AccountTree from '@mui/icons-material/AccountTreeOutlined';
import Apartment from '@mui/icons-material/ApartmentOutlined';
import Folder from '@mui/icons-material/FolderOutlined';
import Launch from '@mui/icons-material/RocketLaunchOutlined';
import MenuBook from '@mui/icons-material/MenuBookOutlined';
import Hub from '@mui/icons-material/HubOutlined';
import Person from '@mui/icons-material/PersonOutlined';
import PostAdd from '@mui/icons-material/PostAddOutlined';
import Search from '@mui/icons-material/Search';
import Settings from '@mui/icons-material/SettingsOutlined';
import { Badge, Box, IconButton, InputAdornment, Link as MuiLink, List, ListItemButton, ListItemIcon, ListItemText, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { useEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useApi } from '../api.ts';
import { useIsAdmin } from '../auth.tsx';
import { Brand, BrandMark } from './Brand.tsx';
import { AppNav } from './portal/AppNav.tsx';

export type SidebarMode = 'full' | 'icon' | 'closed';
export const SIDEBAR_WIDTH: Record<SidebarMode, number> = { full: 220, icon: 60, closed: 0 };

/** `admin`: platform administrators only. Invited members see My organizations, Apps and Profile. */
export const NAV: Array<{ to: string; label: string; icon: ReactNode; admin?: boolean; badge?: 'requests' }> = [
  { to: '/', label: 'Dashboard', icon: <Dashboard />, admin: true },
  { to: '/my-organizations', label: 'My organizations', icon: <Launch /> },
  { to: '/organizations', label: 'Organizations', icon: <Apartment />, admin: true },
  { to: '/apps', label: 'Apps', icon: <AccountTree /> },
  { to: '/standards', label: 'Standards', icon: <MenuBook />, admin: true },
  { to: '/create', label: 'Create app', icon: <AddCircleOutline />, admin: true },
  { to: '/projects', label: 'Projects', icon: <Folder />, admin: true },
  { to: '/integrations', label: 'Integrations', icon: <Hub />, admin: true },
  { to: '/integration-requests', label: 'Integration requests', icon: <PostAdd />, admin: true, badge: 'requests' },
  { to: '/config', label: 'Configuration', icon: <Settings />, admin: true },
  { to: '/profile', label: 'Profile', icon: <Person /> },
];

export function navFor(admin: boolean) {
  return NAV.filter((item) => admin || !item.admin);
}

const HELP_LINKS = [
  { to: '/standards?file=agent.md', label: 'Project standards' },
  { to: '/config?file=tools%2Fcreate-app%2FSKILL.md', label: 'Create-app skill' },
  { to: '/config?tab=settings', label: 'Portal settings' },
];

/** Fired by the Integration requests page after a change, so the menu badge refreshes. */
export const REQUESTS_CHANGED_EVENT = 'portal:integration-requests-changed';

/** Number of integration requests still waiting for an answer (platform admins only). */
function useOpenRequests(admin: boolean, pathname: string): number {
  const { data, reload } = useApi<{ requested: number }>(admin ? '/platform/integration-requests/summary' : null);
  useEffect(() => {
    void reload();
  }, [pathname, reload]);
  useEffect(() => {
    const refresh = () => void reload();
    window.addEventListener(REQUESTS_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(REQUESTS_CHANGED_EVENT, refresh);
  }, [reload]);
  return data?.requested ?? 0;
}

export function isActive(pathname: string, to: string): boolean {
  return to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`);
}

type Props = Readonly<{ mode: SidebarMode; onModeChange: (mode: SidebarMode) => void; onNavigate?: () => void }>;

export function Sidebar({ mode, onModeChange, onNavigate }: Props) {
  const location = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const searchInput = useRef<HTMLInputElement>(null);
  const admin = useIsAdmin();
  const full = mode === 'full';
  const openRequests = useOpenRequests(admin, location.pathname);

  const search = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!query.trim()) return;
    void navigate(`/standards?q=${encodeURIComponent(query.trim())}`);
    onNavigate?.();
  };

  const openSearch = () => {
    onModeChange('full');
    setTimeout(() => searchInput.current?.focus(), 220);
  };

  return (
    <Box
      component="aside"
      aria-label="Sidebar"
      sx={{
        width: SIDEBAR_WIDTH[mode], height: '100%', display: 'flex', flexDirection: 'column', overflowX: 'hidden',
        bgcolor: 'background.paper', borderRight: 1, borderColor: 'divider',
        p: full ? 1.5 : 1, transition: 'width 200ms ease, padding 200ms ease', '@media (prefers-reduced-motion: reduce)': { transition: 'none' },
      }}
    >
      <Box sx={{ mb: 1.5, display: 'flex', flexDirection: 'column', alignItems: full ? 'flex-start' : 'center', justifyContent: 'center', minHeight: 32, px: full ? 0.5 : 0 }}>
        {full ? <Brand compact /> : <BrandMark size={36} />}
        {full && <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.4 }}>Super-admin</Typography>}
      </Box>

      {!admin ? null : full ? (
        <form onSubmit={search} role="search">
          <TextField
            size="small" fullWidth placeholder="Search standards…" value={query} onChange={(event) => setQuery(event.target.value)} inputRef={searchInput}
            slotProps={{ htmlInput: { 'aria-label': 'Search standards' }, input: { endAdornment: <InputAdornment position="end"><Search fontSize="small" /></InputAdornment> } }}
          />
        </form>
      ) : (
        <Tooltip title="Search standards" placement="right">
          <IconButton onClick={openSearch} aria-label="Search standards" sx={{ alignSelf: 'center', border: 1, borderColor: 'divider', borderRadius: 1 }}>
            <Search fontSize="small" />
          </IconButton>
        </Tooltip>
      )}

      {full && <Typography variant="overline" color="text.secondary" sx={{ mt: 2, mb: 0, px: 1, lineHeight: 2 }}>Menu</Typography>}
      <List component="nav" aria-label="Main navigation" sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, mt: full ? 0 : 1.5 }}>
        {navFor(admin).map((item) => {
          const active = isActive(location.pathname, item.to);
          const count = item.badge === 'requests' ? openRequests : 0;
          const label = count ? `${item.label}, ${count} waiting` : item.label;
          const button = (
            <ListItemButton
              key={item.to} component={Link} to={item.to} onClick={onNavigate} aria-current={active ? 'page' : undefined} aria-label={full && !count ? undefined : label}
              sx={{
                borderRadius: 1, justifyContent: full ? 'flex-start' : 'center', px: full ? 1 : 1, py: 0.4, minHeight: 32,
                bgcolor: active ? 'action.selected' : 'transparent', boxShadow: active ? (t) => `inset 2px 0 0 ${t.palette.primary.main}` : 'none',
              }}
            >
              <ListItemIcon sx={{ minWidth: full ? 30 : 0, '& svg': { fontSize: 18 }, color: active ? 'text.primary' : 'text.secondary' }}>
                {count ? <Badge badgeContent={count} color="primary" max={99} sx={{ '& .MuiBadge-badge': { fontSize: 10, height: 16, minWidth: 16 } }}>{item.icon}</Badge> : item.icon}
              </ListItemIcon>
              {full && <ListItemText primary={item.label} slotProps={{ primary: { sx: { fontWeight: active ? 600 : 500, fontSize: 13 } } }} />}
            </ListItemButton>
          );
          return full ? button : <Tooltip key={item.to} title={label} placement="right">{button}</Tooltip>;
        })}
      </List>
      <AppNav full={full} onNavigate={onNavigate} />

      <Box sx={{ flexGrow: 1 }} />
      {full && admin && (
        <Stack spacing={0.75} sx={{ px: 1, mb: 1.5 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>Need help?</Typography>
          {HELP_LINKS.map((link) => (
            <MuiLink key={link.to} component={Link} to={link.to} onClick={onNavigate} variant="body2" color="text.secondary" underline="hover">{link.label}</MuiLink>
          ))}
        </Stack>
      )}
      <Tooltip title={full ? 'Collapse to icons' : 'Expand sidebar'} placement="right">
        <IconButton
          onClick={() => onModeChange(full ? 'icon' : 'full')} aria-label={full ? 'Collapse sidebar to icons' : 'Expand sidebar'}
          sx={{ alignSelf: full ? 'flex-end' : 'center', border: 1, borderColor: 'divider', borderRadius: 1 }}
        >
          {full ? <ChevronLeft fontSize="small" /> : <ChevronRight fontSize="small" />}
        </IconButton>
      </Tooltip>
    </Box>
  );
}
