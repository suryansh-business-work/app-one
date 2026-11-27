import { Avatar } from '@mui/material';
import type { PublicUser } from '../api.ts';
import { accent, accentGradient } from '../theme.ts';

export function initials(name: string): string {
  return name.split(' ').filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('');
}

/** The user's photo, or their initials on the accent gradient. */
export function UserAvatar({ user, size = 32 }: Readonly<{ user: PublicUser; size?: number }>) {
  return (
    <Avatar
      variant="rounded"
      alt={user.name}
      src={user.photoVersion ? `/api/profile/photo?v=${user.photoVersion}` : undefined}
      sx={{ width: size, height: size, background: accentGradient, color: accent.contrastText, fontSize: size * 0.42, fontWeight: 700 }}
    >
      {initials(user.name)}
    </Avatar>
  );
}
