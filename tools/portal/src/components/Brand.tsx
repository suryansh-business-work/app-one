import AutoAwesomeMosaic from '@mui/icons-material/AutoAwesomeMosaic';
import { Box, Stack, Typography } from '@mui/material';
import { accent, accentGradient } from '../theme.ts';

export function BrandMark({ size = 36 }: Readonly<{ size?: number }>) {
  return (
    <Box
      aria-hidden
      sx={{ width: size, height: size, borderRadius: 1, background: accentGradient, display: 'grid', placeItems: 'center', color: accent.contrastText, flexShrink: 0 }}
    >
      <AutoAwesomeMosaic sx={{ fontSize: size * 0.58 }} />
    </Box>
  );
}

export function Brand({ compact = false }: Readonly<{ compact?: boolean }>) {
  return (
    <Stack direction="row" spacing={compact ? 1 : 1.25} sx={{ alignItems: 'center' }}>
      <BrandMark size={compact ? 28 : 32} />
      <Typography sx={{ fontWeight: 700, fontSize: compact ? 15 : 18, letterSpacing: '-0.01em' }} noWrap>Standards Portal</Typography>
    </Stack>
  );
}
