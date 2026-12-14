import { Box, CircularProgress, Dialog, Stack, Typography, useMediaQuery } from '@mui/material';
import { useEffect, useState } from 'react';
import { BrandMark } from '../Brand.tsx';
import { appIconFor } from './appIcons.tsx';
import type { CatalogApp } from './shared.tsx';

/** How long the screen stays up at the least, so a fast server does not make it flash. */
export const SETUP_MIN_MS = 2400;
/** Apps shown as tiles; the rest are counted ("and 9 more"). */
const SHOWN = 6;
/** Gap between one tile appearing and the next. */
const STEP_MS = 320;

type Props = Readonly<{ open: boolean; orgName: string; apps: readonly Pick<CatalogApp, 'id' | 'name' | 'icon'>[] }>;

/**
 * Full screen while a new organization is created: "Setting up your DashApp workspace", its apps as icons that
 * appear one by one, a line naming the app being readied, and a spinner.
 */
export function WorkspaceSetup({ open, orgName, apps }: Props) {
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const shown = apps.slice(0, SHOWN);
  const more = apps.length - shown.length;
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!open) {
      setStep(0);
      return;
    }
    const timer = setInterval(() => setStep((value) => value + 1), STEP_MS);
    return () => clearInterval(timer);
  }, [open]);

  const visible = reduceMotion ? shown.length : Math.min(step, shown.length);
  const current = apps.length ? apps[step % apps.length] : undefined;
  const name = orgName.trim() || 'your organization';

  return (
    <Dialog
      open={open} fullScreen aria-labelledby="workspace-setup-title" aria-describedby="workspace-setup-status"
      slotProps={{ paper: { sx: { bgcolor: 'background.default', backgroundImage: 'none' } } }}
    >
      <Stack spacing={5} sx={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', px: 2, py: 6, textAlign: 'center' }} aria-busy>
        <Stack spacing={1.5} sx={{ alignItems: 'center' }}>
          <BrandMark size={40} />
          <Typography id="workspace-setup-title" variant="h4" component="h1" sx={{ fontWeight: 500, fontSize: { xs: 22, sm: 28 } }}>
            Setting up your DashApp workspace
          </Typography>
          <Typography variant="body2" color="text.secondary">for {name}</Typography>
        </Stack>

        <Box component="ul" aria-label="Apps" sx={{ listStyle: 'none', p: 0, m: 0, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: { xs: 2.5, sm: 4 }, maxWidth: 720 }}>
          {shown.map((app, index) => {
            const Icon = appIconFor(app.icon);
            const on = index < visible;
            return (
              <Box
                component="li" key={app.id}
                sx={{
                  width: 88, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1,
                  opacity: on ? 1 : 0.25, transform: on ? 'none' : 'translateY(6px)', transition: reduceMotion ? 'none' : 'opacity 300ms ease, transform 300ms ease',
                }}
              >
                <Box
                  aria-hidden
                  sx={{
                    width: 52, height: 52, borderRadius: 1.5, display: 'grid', placeItems: 'center', border: 1,
                    borderColor: on ? 'primary.main' : 'divider', bgcolor: on ? 'action.selected' : 'background.paper', color: on ? 'primary.main' : 'text.secondary',
                    transition: reduceMotion ? 'none' : 'all 300ms ease',
                  }}
                >
                  <Icon sx={{ fontSize: 28 }} />
                </Box>
                <Typography variant="body2" sx={{ fontWeight: 500 }}>{app.name}</Typography>
              </Box>
            );
          })}
        </Box>
        {more > 0 && <Typography variant="caption" color="text.secondary" sx={{ mt: '-24px !important' }}>and {more} more apps</Typography>}

        <Stack spacing={2.5} sx={{ alignItems: 'center' }}>
          <Typography id="workspace-setup-status" role="status" variant="body1" color="text.secondary">
            {current ? `Getting ${current.name} ready…` : 'Creating a space with all you need to get work done'}
          </Typography>
          <CircularProgress size={28} thickness={4} aria-label="Setting up" />
        </Stack>
      </Stack>
    </Dialog>
  );
}
