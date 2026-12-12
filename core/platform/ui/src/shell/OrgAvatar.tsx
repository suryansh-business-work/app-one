import Avatar from '@mui/material/Avatar';
import { useState } from 'react';
import { initials } from '../format.ts';
import { tokens } from '../theme.ts';
import type { SessionOrg } from '../types.ts';

/** The organization's logo, or its initials when it has none (or the image fails to load). */
export function OrgAvatar({ org, size = 28 }: Readonly<{ org: Pick<SessionOrg, 'name' | 'logo'>; size?: number }>) {
  const [broken, setBroken] = useState(false);
  const showLogo = !!org.logo && !broken;
  return (
    <Avatar
      variant="rounded"
      src={showLogo ? org.logo ?? undefined : undefined}
      alt={showLogo ? `${org.name} logo` : undefined}
      slotProps={{ img: { onError: () => setBroken(true), style: { objectFit: 'contain' } } }}
      sx={{
        width: size, height: size, fontSize: size * 0.4, fontWeight: 700,
        bgcolor: showLogo ? tokens.card : tokens.violetSoft, color: tokens.violet,
        border: 1, borderColor: 'divider',
      }}
    >
      {initials(org.name)}
    </Avatar>
  );
}
