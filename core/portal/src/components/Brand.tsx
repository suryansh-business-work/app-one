import { Box, useTheme } from '@mui/material';

/** The dashapp.cloud logo (core/dashapp/website/public/logo.svg), inlined so it follows the light or dark theme. */
export const BRAND_DOTS = 'M27 0h2v2h-2ZM30 0h2v2h-2ZM33 0h2v2h-2ZM24 3h2v2h-2ZM27 3h2v2h-2ZM30 3h2v2h-2ZM33 3h2v2h-2ZM36 3h2v2h-2ZM18 6h2v2h-2ZM21 6h2v2h-2ZM24 6h2v2h-2ZM27 6h2v2h-2ZM30 6h2v2h-2ZM33 6h2v2h-2ZM36 6h2v2h-2ZM39 6h2v2h-2ZM42 6h2v2h-2ZM15 9h2v2h-2ZM18 9h2v2h-2ZM21 9h2v2h-2ZM24 9h2v2h-2ZM27 9h2v2h-2ZM30 9h2v2h-2ZM33 9h2v2h-2ZM36 9h2v2h-2ZM39 9h2v2h-2ZM42 9h2v2h-2ZM12 12h2v2h-2ZM15 12h2v2h-2ZM18 12h2v2h-2ZM21 12h2v2h-2ZM24 12h2v2h-2ZM27 12h2v2h-2ZM30 12h2v2h-2ZM33 12h2v2h-2ZM36 12h2v2h-2ZM39 12h2v2h-2ZM42 12h2v2h-2ZM45 12h2v2h-2ZM12 15h2v2h-2ZM15 15h2v2h-2ZM18 15h2v2h-2ZM21 15h2v2h-2ZM24 15h2v2h-2ZM27 15h2v2h-2ZM30 15h2v2h-2ZM33 15h2v2h-2ZM36 15h2v2h-2ZM39 15h2v2h-2ZM42 15h2v2h-2ZM45 15h2v2h-2ZM15 18h2v2h-2ZM18 18h2v2h-2ZM21 18h2v2h-2ZM24 18h2v2h-2ZM27 18h2v2h-2ZM30 18h2v2h-2ZM33 18h2v2h-2ZM36 18h2v2h-2ZM39 18h2v2h-2ZM42 18h2v2h-2Z';
export const BRAND_BARS = 'M0 6h5v2h-5ZM0 12h8v2h-8ZM0 18h5v2h-5Z';

function useInk() {
  const dark = useTheme().palette.mode === 'dark';
  return { ink: dark ? '#f3f1f6' : '#141218', accent: dark ? '#ff4d7d' : '#d10f49', muted: dark ? '#aaa5b3' : '#5d5866' };
}

/** The pixel mark on its own (collapsed sidebar). */
export function BrandMark({ size = 36 }: Readonly<{ size?: number }>) {
  const { ink, accent } = useInk();
  return (
    <Box component="svg" viewBox="0 4 94 40" role="img" aria-label="dashapp.cloud" sx={{ width: size, height: size * (40 / 94), display: 'block', flexShrink: 0 }}>
      <g transform="translate(0 4) scale(2)" shapeRendering="crispEdges">
        <path fill={ink} d={BRAND_DOTS} />
        <path fill={accent} d={BRAND_BARS} />
      </g>
    </Box>
  );
}

/** The full logo: pixel mark and the dashapp.cloud wordmark. */
export function Brand({ compact = false }: Readonly<{ compact?: boolean }>) {
  const { ink, accent, muted } = useInk();
  const height = compact ? 24 : 32;
  return (
    <Box component="svg" viewBox="0 0 340 48" role="img" aria-label="dashapp.cloud" sx={{ height, width: height * (340 / 48), maxWidth: '100%', display: 'block', flexShrink: 0 }}>
      <title>dashapp.cloud</title>
      <g transform="translate(0 4) scale(2)" shapeRendering="crispEdges">
        <path fill={ink} d={BRAND_DOTS} />
        <path fill={accent} d={BRAND_BARS} />
      </g>
      <text x="110" y="35" fontFamily="Inter, 'Segoe UI', Arial, sans-serif" fontSize="30" fontWeight="700" letterSpacing="-1.2" fill={ink}>
        dashapp<tspan fill={accent}>.</tspan><tspan fontWeight="500" fill={muted}>cloud</tspan>
      </text>
    </Box>
  );
}
