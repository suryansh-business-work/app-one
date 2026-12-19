import { Box, Stack, Typography, type SxProps, type Theme } from '@mui/material';
import type { ReactNode } from 'react';

/** Widest useful content: forms and reading, lists and cards, or boards and previews that need the whole window. */
const WIDTH = { form: 760, normal: 1160, wide: 1440 } as const;

type HeaderProps = Readonly<{
  title: ReactNode;
  /** One or two short sentences: what this page is for. */
  description?: ReactNode;
  /** Before the title: a logo or an icon. */
  icon?: ReactNode;
  /** Beside the title: a status. */
  badge?: ReactNode;
  /** At the right, or below the title on phones. */
  actions?: ReactNode;
}>;

export function PageHeader({ title, description, icon, badge, actions }: HeaderProps) {
  return (
    <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: { sm: 'center' }, gap: 2, minWidth: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexGrow: 1, minWidth: 0 }}>
        {icon}
        <Box sx={{ minWidth: 0 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.25 }}>
            <Typography variant="h4" component="h2" sx={{ overflowWrap: 'anywhere' }}>{title}</Typography>
            {badge}
          </Box>
          {description && <Typography component="div" sx={{ mt: 0.75, maxWidth: '68ch', color: 'text.secondary', overflowWrap: 'anywhere' }}>{description}</Typography>}
        </Box>
      </Box>
      {actions && <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, flexShrink: 0 }}>{actions}</Box>}
    </Box>
  );
}

/** Every signed-in page: its title and what it is for, then the sections with room between them. */
export function Page({ width = 'normal', back, children, ...header }: HeaderProps & Readonly<{ width?: keyof typeof WIDTH; back?: ReactNode; children: ReactNode }>) {
  return (
    <Stack spacing={{ xs: 2.5, md: 3.5 }} sx={{ maxWidth: WIDTH[width], minWidth: 0, mx: 'auto' }}>
      {back ? <Stack spacing={1.5} sx={{ alignItems: 'stretch' }}><Box>{back}</Box><PageHeader {...header} /></Stack> : <PageHeader {...header} />}
      {children}
    </Stack>
  );
}

/** Cards side by side on wide screens, below one another on phones. */
export function CardGrid({ columns = 'minmax(0, 1fr) minmax(0, 1fr)', from = 'md', sx, children }: Readonly<{ columns?: string; from?: 'md' | 'lg'; sx?: SxProps<Theme>; children: ReactNode }>) {
  return (
    <Box sx={[{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', [from]: columns }, gap: { xs: 2.5, md: 3 } }, ...(Array.isArray(sx) ? sx : [sx])]}>
      {children}
    </Box>
  );
}
