import ArrowBack from '@mui/icons-material/ArrowBack';
import { Link as MuiLink } from '@mui/material';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/** The way up, over a page's title. */
export function BackLink({ to, children }: Readonly<{ to: string; children: ReactNode }>) {
  return <MuiLink component={Link} to={to} variant="body2" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, minHeight: 32 }}><ArrowBack sx={{ fontSize: 18 }} />{children}</MuiLink>;
}
