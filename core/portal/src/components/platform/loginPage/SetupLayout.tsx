import { Box } from '@mui/material';
import type { ReactNode } from 'react';

/** The form at the left and its preview, which stays in view, at the right; below one another on small screens. */
export function SetupLayout({ preview, children }: Readonly<{ preview: ReactNode; children: ReactNode }>) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 480px) minmax(0, 1fr)' }, gap: 3, alignItems: 'start' }}>
      <Box sx={{ minWidth: 0 }}>{children}</Box>
      <Box sx={{ position: { lg: 'sticky' }, top: { lg: 88 }, minWidth: 0 }}>{preview}</Box>
    </Box>
  );
}
