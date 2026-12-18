import Chip from '@mui/material/Chip';
import { t } from '../i18n/texts.ts';
import { tokens } from '../theme.ts';
import type { SessionApp } from '../types.ts';

/** "crm.deals:<id>" → "CRM" (the portal's name when known), for records another portal's event created. */
export function sourceName(source: string, apps: readonly SessionApp[]): string {
  const portal = source.replace(/[.:][\s\S]*$/, '');
  return apps.find((app) => app.id === portal)?.name ?? portal;
}

export function SourceChip({ source, apps }: Readonly<{ source: string | null; apps: readonly SessionApp[] }>) {
  if (!source) return null;
  return (
    <Chip
      label={t('from {{portal}}', { portal: t(sourceName(source, apps)) })} title={source}
      sx={{ height: 18, fontSize: '0.6875rem', bgcolor: tokens.violetSoft, color: tokens.violet, ml: 0.75, verticalAlign: 'middle' }}
    />
  );
}
