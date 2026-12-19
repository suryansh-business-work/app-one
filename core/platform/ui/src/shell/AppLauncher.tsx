import Apps from '@mui/icons-material/Apps';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Popover from '@mui/material/Popover';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { appTexts } from '../i18n/definition.ts';
import { t } from '../i18n/texts.ts';
import { titleCase } from '../format.ts';
import { tokens } from '../theme.ts';
import type { SessionApp, SessionOrg } from '../types.ts';

export type AppGroup = { group: string; apps: SessionApp[] };

/** Portals the user may open in this organization, grouped in the order the groups first appear. */
export function launcherGroups(apps: readonly SessionApp[], org: SessionOrg): AppGroup[] {
  const groups: AppGroup[] = [];
  for (const app of apps) {
    if (!org.portals.includes(app.id)) continue;
    const group = groups.find((g) => g.group === app.group);
    if (group) group.apps.push(app);
    else groups.push({ group: app.group, apps: [app] });
  }
  return groups;
}

export function appUrl(app: SessionApp, org: SessionOrg): string {
  return `${app.url.replace(/\/+$/, '')}/o/${encodeURIComponent(org.slug)}`;
}

type Props = Readonly<{ apps: readonly SessionApp[]; org: SessionOrg; currentId: string }>;

/** Grid of the organization's portals; the current one is highlighted. */
export function AppLauncher({ apps, org, currentId }: Props) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const groups = launcherGroups(apps, org).map((g) => ({ group: t(titleCase(g.group)), apps: g.apps.map(appTexts) }));
  return (
    <>
      <Tooltip title={t('Apps')}>
        <IconButton aria-label={t('Open apps')} aria-haspopup="dialog" onClick={(event) => setAnchor(event.currentTarget)}><Apps fontSize="small" /></IconButton>
      </Tooltip>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)} slotProps={{ paper: { variant: 'outlined', role: 'dialog', 'aria-label': t('Apps') } }} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <Box component="nav" aria-label={t('Apps')} sx={{ width: 400, maxWidth: '100%', maxHeight: '70vh', overflowY: 'auto', p: 2 }}>
          {groups.length === 0 && <Typography variant="body2" color="text.secondary">{t('No other apps in {{org}}.', { org: org.name })}</Typography>}
          {groups.map(({ group, apps: items }) => (
            <Box key={group} sx={{ '& + &': { mt: 2 } }}>
              <Typography variant="overline" component="h2" sx={{ color: 'text.secondary', lineHeight: 2, fontWeight: 600 }}>{group}</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(112px, 1fr))', gap: 1 }}>
                {items.map((app) => {
                  const current = app.id === currentId;
                  return (
                    <Link
                      key={app.id} href={appUrl(app, org)} underline="none" color="inherit" title={app.summary} aria-current={current ? 'page' : undefined}
                      sx={{
                        display: 'block', px: 1.25, py: 1.25, borderRadius: 1, border: 1, fontSize: '0.875rem', lineHeight: '22px', fontWeight: 600,
                        borderColor: current ? 'primary.main' : 'divider', bgcolor: current ? tokens.accentSoft : 'transparent',
                        color: current ? tokens.accentText : 'text.primary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        '&:hover': { borderColor: current ? 'primary.main' : tokens.borderStrong, bgcolor: current ? tokens.accentSoft : 'action.hover' },
                      }}
                    >
                      {app.name}
                    </Link>
                  );
                })}
              </Box>
            </Box>
          ))}
        </Box>
      </Popover>
    </>
  );
}
