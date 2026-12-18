import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import { t } from '../i18n/texts.ts';
import { DashAppLogo } from './DashAppLogo.tsx';

export const DEFAULT_WEBSITE = 'https://dashapp.cloud/';

/** Thin "Powered by dashapp.cloud" line. */
export function Footer({ website = DEFAULT_WEBSITE }: Readonly<{ website?: string }>) {
  return (
    <Box component="footer" sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75, py: 0.75, px: 2, borderTop: 1, borderColor: 'divider', bgcolor: 'background.paper' }}>
      <Typography variant="caption">{t('Powered by')}</Typography>
      <Link href={website} aria-label={t('dashapp.cloud website')} sx={{ display: 'inline-flex', opacity: 0.85, '&:hover': { opacity: 1 } }}>
        <DashAppLogo height={14} />
      </Link>
    </Box>
  );
}
