import { Box } from '@mui/material';
import {
  siAppstore, siCloudflare, siExpo, siFacebook, siGithub, siGoogleanalytics, siGooglemaps, siGoogleplay, siInstagram, siThreads,
  type SimpleIcon,
} from 'simple-icons';
import type { IntegrationDef } from '../../../server/catalog/index.ts';

/** Brand marks from simple-icons (CC0) where available; other services get a monogram in their brand colour. */
const ICONS: Record<string, SimpleIcon> = {
  apple: siAppstore, google: siGoogleplay, expo: siExpo, github: siGithub, cloudflare: siCloudflare,
  'google-maps': siGooglemaps, 'google-analytics': siGoogleanalytics, facebook: siFacebook, instagram: siInstagram, threads: siThreads,
};

export function BrandIcon({ def, size = 40 }: Readonly<{ def: IntegrationDef; size?: number }>) {
  const icon = ICONS[def.id];
  return (
    <Box
      aria-hidden
      sx={{
        width: size, height: size, borderRadius: 1, flexShrink: 0, display: 'grid', placeItems: 'center',
        bgcolor: icon ? '#FFFFFF' : def.brand.color, border: 1, borderColor: 'divider',
        color: '#FFFFFF', fontWeight: 800, fontSize: size * (def.brand.monogram.length > 2 ? 0.28 : 0.36), letterSpacing: '-0.02em',
      }}
    >
      {icon ? (
        <svg role="img" viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58} fill={`#${icon.hex}`}>
          <path d={icon.path} />
        </svg>
      ) : (
        def.brand.monogram
      )}
    </Box>
  );
}
