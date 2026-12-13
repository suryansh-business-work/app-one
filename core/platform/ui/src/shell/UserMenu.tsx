import AdminPanelSettings from '@mui/icons-material/AdminPanelSettingsOutlined';
import Logout from '@mui/icons-material/Logout';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { initials } from '../format.ts';
import { tokens } from '../theme.ts';
import type { Session } from '../types.ts';

/** Who is signed in, a link to the super-admin for platform admins, and sign out. */
export function UserMenu({ session }: Readonly<{ session: Session }>) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { user } = session;
  const name = user.name || user.email;
  return (
    <>
      <IconButton aria-label={`Account: ${name}`} aria-haspopup="menu" onClick={(event) => setAnchor(event.currentTarget)}>
        <Avatar sx={{ width: 26, height: 26, fontSize: 11, fontWeight: 700, bgcolor: tokens.button, color: tokens.onButton }}>{initials(name)}</Avatar>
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
            {session.superadmin.name || 'Super-admin'}
          </MenuItem>
        )}
        <MenuItem component="a" href={session.logout}>
          <ListItemIcon><Logout fontSize="small" /></ListItemIcon>
          Sign out
        </MenuItem>
      </Menu>
    </>
  );
}
