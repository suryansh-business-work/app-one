import AdminPanelSettings from '@mui/icons-material/AdminPanelSettingsOutlined';
import Logout from '@mui/icons-material/Logout';
import Translate from '@mui/icons-material/Translate';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { t } from '../i18n/texts.ts';
import { initials } from '../format.ts';
import { tokens } from '../theme.ts';
import type { Session, SessionOrg } from '../types.ts';
import { LanguageMenu } from './LanguageMenu.tsx';

/** Who is signed in, the language of the screens (where `org` offers more than one), a link to the super-admin for platform admins, and sign out. */
export function UserMenu({ session, org = null }: Readonly<{ session: Session; org?: SessionOrg | null }>) {
  const [languagesAt, setLanguagesAt] = useState<HTMLElement | null>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { user } = session;
  const name = user.name || user.email;
  const languages = org?.i18n && org.i18n.languages.length > 1 ? org.i18n : null;
  const language = languages?.languages.find((l) => l.code === languages.locale)?.nativeName;
  return (
    <>
      <IconButton aria-label={`${initials(name)}, ${t('Account: {{name}}', { name })}`} aria-haspopup="menu" onClick={(event) => setAnchor(event.currentTarget)}>
        <Avatar sx={{ width: 32, height: 32, fontSize: 13, fontWeight: 700, bgcolor: tokens.button, color: tokens.onButton }}>{initials(name)}</Avatar>
      </IconButton>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <Box sx={{ px: 2, py: 0.75, maxWidth: 260 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{name}</Typography>
          <Typography variant="caption" component="p" noWrap>{user.email}</Typography>
        </Box>
        <Divider />
        {user.admin && (
          <MenuItem component="a" href={session.superadmin.url}>
            <ListItemIcon><AdminPanelSettings fontSize="small" /></ListItemIcon>
            {session.superadmin.name || t('Super-admin')}
          </MenuItem>
        )}
        {languages && (
          <MenuItem aria-haspopup="menu" onClick={() => { setLanguagesAt(anchor); setAnchor(null); }}>
            <ListItemIcon><Translate fontSize="small" /></ListItemIcon>
            {t('Language: {{name}}', { name: language ?? languages.locale })}
          </MenuItem>
        )}
        <MenuItem component="a" href={session.logout}>
          <ListItemIcon><Logout fontSize="small" /></ListItemIcon>
          {t('Sign out')}
        </MenuItem>
      </Menu>
      {languages && <LanguageMenu org={org!} anchorEl={languagesAt} onClose={() => setLanguagesAt(null)} />}
    </>
  );
}
