import { Box, Stack, Typography, useTheme } from '@mui/material';
import { CLOUD_ROWS, BARS } from '../../shared/mark.ts';
import { t } from '../../shared/texts.ts';

const cells = CLOUD_ROWS.flatMap(([first, last], row) => Array.from({ length: last - first + 1 }, (_, n) => `M${(first + n) * 3} ${row * 3}h2v2h-2Z`)).join('');
const bars = BARS.map(([row, length]) => `M0 ${row * 3}h${length * 3 - 1}v2h-${length * 3 - 1}Z`).join('');

/** The pixel cloud of DashApp. */
export function Mark({ width = 44, quiet = false }: Readonly<{ width?: number | string; quiet?: boolean }>) {
  const { palette } = useTheme();
  return (
    <Box component="svg" viewBox="0 0 47 20" aria-hidden="true" shapeRendering="crispEdges" sx={{ width, display: 'block', flexShrink: 0 }}>
      <path fill={quiet ? '#ffffff' : palette.text.primary} fillOpacity={quiet ? 0.2 : 1} d={cells} />
      <path fill={quiet ? '#ffffff' : palette.primary.main} fillOpacity={quiet ? 0.5 : 1} d={bars} />
    </Box>
  );
}

export const Brand = () => (
  <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', minWidth: 0 }}>
    <Mark />
    <Typography component="p" sx={{ fontWeight: 700, lineHeight: 1.25, letterSpacing: '-0.01em' }}>{t('app.name')}</Typography>
  </Stack>
);
