import Menu from '@mui/icons-material/Menu';
import Box from '@mui/material/Box';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import ListSubheader from '@mui/material/ListSubheader';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import { Fragment, useState, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { canManage, sectionPath } from '../context.ts';
import { tokens } from '../theme.ts';
import type { PortalDefinition, Section, Session, SessionOrg } from '../types.ts';
import { AppLauncher } from './AppLauncher.tsx';
import { Footer } from './Footer.tsx';
import { OrgAvatar } from './OrgAvatar.tsx';
import { OrgSwitcher } from './OrgSwitcher.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';
import { UserMenu } from './UserMenu.tsx';

export const HEADER_HEIGHT = 48;
export const NAV_WIDTH = 200;

/** Sections this person sees: the members section only for organization owners and admins. */
export function visibleSections(definition: PortalDefinition, session: Session, org: SessionOrg): Section[] {
  return definition.sections.filter((section) => (section.kind !== 'members' || canManage(session, org)) && (!section.admin || session.user.admin));
}

type HeaderProps = Readonly<{ session: Session; org: SessionOrg | null; portalName: string; section?: string; onMenu?: () => void }>;

/** 48px header: organization (switcher), portal name, app launcher and account menu. */
export function Header({ session, org, portalName, section, onMenu }: HeaderProps) {
  return (
    <Box
      component="header"
      sx={{ position: 'sticky', top: 0, zIndex: 'appBar', height: HEADER_HEIGHT, flexShrink: 0, display: 'flex', alignItems: 'center', gap: 0.5, px: { xs: 0.5, sm: 1.5 }, bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider', minWidth: 0 }}
    >
      {onMenu && <IconButton aria-label="Open navigation" onClick={onMenu}><Menu fontSize="small" /></IconButton>}
      {org && <OrgAvatar org={org} size={26} />}
      <Box sx={{ display: 'flex', alignItems: 'center', minWidth: 0, flexGrow: 1 }}>
        <OrgSwitcher orgs={session.orgs} current={org} section={section}>
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: { xs: 110, sm: 240 } }}>{org?.name ?? 'Organizations'}</Box>
        </OrgSwitcher>
        <Typography component="span" sx={{ color: 'text.secondary', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>
          <Box component="span" sx={{ color: tokens.borderStrong, mr: 0.75 }} aria-hidden>·</Box>{portalName}
        </Typography>
      </Box>
      {org && <AppLauncher apps={session.apps} org={org} currentId={session.portal.id} />}
      <ThemeToggle />
      <UserMenu session={session} />
    </Box>
  );
}

type NavProps = Readonly<{ sections: Section[]; org: string; active: string; onNavigate?: () => void }>;

function NavList({ sections, org, active, onNavigate }: NavProps) {
  return (
    <List component="nav" aria-label="Sections" sx={{ px: 1, py: 1 }}>
      {sections.map((section, index) => {
        const selected = section.id === active;
        const heading = section.group && section.group !== sections[index - 1]?.group ? section.group : null;
        return (
          <Fragment key={section.id}>
            {heading && (
              <ListSubheader disableSticky sx={{ bgcolor: 'transparent', lineHeight: 2, mt: 1, px: 1, fontSize: '0.6875rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'text.secondary' }}>
                {heading}
              </ListSubheader>
            )}
            <ListItemButton
              component={RouterLink} to={sectionPath(org, section.id)} selected={selected} onClick={onNavigate}
              aria-current={selected ? 'page' : undefined}
              sx={{ borderRadius: 1, mb: 0.25, py: 0.25, '&.Mui-selected': { bgcolor: tokens.accentSoft, color: tokens.accentText, '&:hover': { bgcolor: tokens.accentSoft } } }}
            >
              <ListItemText primary={section.label} slotProps={{ primary: { noWrap: true, sx: { fontWeight: selected ? 600 : 500, fontSize: '0.8125rem' } } }} />
            </ListItemButton>
          </Fragment>
        );
      })}
    </List>
  );
}

type ShellProps = Readonly<{ definition: PortalDefinition; session: Session; org: SessionOrg; section: string; children: ReactNode }>;

/** Header, section navigation (a drawer under 900px), main content and footer. */
export function Shell({ definition, session, org, section, children }: ShellProps) {
  const theme = useTheme();
  const wide = useMediaQuery(theme.breakpoints.up('md'), { noSsr: true });
  const [open, setOpen] = useState(false);
  const sections = visibleSections(definition, session, org);
  const nav = <NavList sections={sections} org={org.slug} active={section} onNavigate={() => setOpen(false)} />;

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', overflowX: 'hidden' }}>
      <Header session={session} org={org} portalName={definition.name} section={section} onMenu={wide ? undefined : () => setOpen(true)} />
      <Box sx={{ display: 'flex', flexGrow: 1, minWidth: 0 }}>
        {wide ? (
          <Box component="aside" sx={{ width: NAV_WIDTH, flexShrink: 0, borderRight: 1, borderColor: 'divider', bgcolor: 'background.paper' }}>
            <Box sx={{ position: 'sticky', top: HEADER_HEIGHT }}>{nav}</Box>
          </Box>
        ) : (
          <Drawer open={open} onClose={() => setOpen(false)} slotProps={{ paper: { sx: { width: NAV_WIDTH } } }}>
            <Typography variant="subtitle2" sx={{ px: 2, pt: 1.5 }}>{definition.name}</Typography>
            {nav}
          </Drawer>
        )}
        <Box component="main" sx={{ flexGrow: 1, minWidth: 0, p: { xs: 1.5, md: 2 } }}>{children}</Box>
      </Box>
      <Footer website={session.website} />
    </Box>
  );
}

/** Header and footer around a message, for pages outside an organization. */
export function BareShell({ session, portalName, children }: Readonly<{ session: Session | null; portalName: string; children: ReactNode }>) {
  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', overflowX: 'hidden' }}>
      {session && <Header session={session} org={null} portalName={portalName} />}
      <Box component="main" sx={{ flexGrow: 1, minWidth: 0, p: 2, display: 'grid', placeItems: 'center' }}>{children}</Box>
      <Footer website={session?.website} />
    </Box>
  );
}
