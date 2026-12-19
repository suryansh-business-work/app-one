import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

/** Section title, one line of description and optional actions on the right. `level` 2 for a part of a page: a page has one h1. */
export function SectionHeader({ title, description, actions, level = 1 }: Readonly<{ title: string; description?: string; actions?: ReactNode; level?: 1 | 2 }>) {
  return (
    <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', columnGap: 2, rowGap: 1.5 }}>
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography variant={`h${level}`}>{title}</Typography>
        {description && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: '75ch' }}>{description}</Typography>}
      </Box>
      {actions}
    </Stack>
  );
}
