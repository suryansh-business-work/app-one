import ArrowBack from '@mui/icons-material/ArrowBack';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { t } from '../i18n/texts.ts';
import { Loading, Problem } from '../kit/display.tsx';
import { tokens } from '../theme.ts';
import { UrlTabs, type TabItem } from './UrlTabs.tsx';

/** Initials of a name, for an avatar without a photo. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1]![0] : '')).toUpperCase() || '?';
}

/** A number on the hero ("Followers 12k", "Next follow-up 15 Dec"), with a hint under it. */
export function StatTile({ label, value, hint, icon }: Readonly<{ label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode }>) {
  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, px: 1.5, py: 1, minWidth: 0, bgcolor: tokens.raised }}>
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: 'text.secondary' }}>
        {icon}
        <Typography variant="caption" color="text.secondary">{label}</Typography>
      </Stack>
      <Typography sx={{ fontSize: '1.0625rem', fontWeight: 650, lineHeight: 1.35, overflowWrap: 'anywhere' }}>{value ?? '—'}</Typography>
      {hint && <Typography variant="caption" color="text.secondary" component="div" sx={{ overflowWrap: 'anywhere' }}>{hint}</Typography>}
    </Box>
  );
}

export type DetailHeroProps = Readonly<{
  title: string;
  /** Under the title ("Creator lead · Mumbai"). */
  subtitle?: ReactNode;
  /** A photo URL; initials when absent. */
  avatar?: string | null;
  /** Status, priority, city and type chips. */
  chips?: ReactNode;
  /** `#tags` under the chips. */
  tags?: readonly string[];
  /** Buttons at the right (Call, WhatsApp, Email, Ask AI, Edit). */
  actions?: ReactNode;
  /** Something large at the far right (a quality score ring). */
  aside?: ReactNode;
  /** Stat tiles under the header. */
  stats?: ReactNode;
}>;

/** The top card of a detail page: avatar, the name as the page's h1, chips, tags, actions and stat tiles. */
export function DetailHero({ title, subtitle, avatar, chips, tags, actions, aside, stats }: DetailHeroProps) {
  return (
    <Paper variant="outlined" sx={{ p: 2, minWidth: 0 }}>
      <Stack direction={{ xs: 'column', md: 'row' }} sx={{ gap: 2, flexWrap: { md: 'wrap' }, alignItems: { md: 'flex-start' } }}>
        <Stack direction="row" spacing={1.5} sx={{ flex: { md: '1 1 360px' }, minWidth: 0, alignItems: 'flex-start' }}>
          <Avatar src={avatar ?? undefined} alt="" sx={{ width: 56, height: 56, bgcolor: tokens.violetSoft, color: tokens.violet, fontWeight: 700 }}>{initials(title)}</Avatar>
          <Box sx={{ minWidth: 0, flexGrow: 1 }}>
            <Typography variant="h1" component="h1" sx={{ overflowWrap: 'anywhere' }}>{title}</Typography>
            {subtitle && <Typography variant="body2" color="text.secondary" component="div">{subtitle}</Typography>}
            {chips && <Stack direction="row" sx={{ gap: 0.75, flexWrap: 'wrap', mt: 0.75 }}>{chips}</Stack>}
            {tags && tags.length > 0 && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, overflowWrap: 'anywhere' }}>{tags.map((tag) => `#${tag}`).join(' ')}</Typography>
            )}
          </Box>
        </Stack>
        {(actions || aside) && (
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', minWidth: 0, flexWrap: 'wrap', gap: 1 }}>
            {actions && <Stack direction="row" sx={{ gap: 0.75, flexWrap: 'wrap' }}>{actions}</Stack>}
            {aside}
          </Stack>
        )}
      </Stack>
      {stats && (
        <Box sx={{ mt: 2, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1 }}>{stats}</Box>
      )}
    </Paper>
  );
}

/** A disabled action that says why ("Add a phone number to call"): a tooltip on a focusable wrapper. */
export function ActionButton({ label, icon, onClick, disabledReason, variant = 'outlined', href }: Readonly<{
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  /** When set, the button is disabled and the reason shows on hover and focus. */
  disabledReason?: string | null;
  variant?: 'outlined' | 'contained' | 'text';
  href?: string;
}>) {
  const button = href && !disabledReason
    ? <Button component="a" href={href} target="_blank" rel="noopener noreferrer" color="inherit" variant={variant} startIcon={icon} onClick={onClick}>{label}</Button>
    : <Button color="inherit" variant={variant} startIcon={icon} onClick={onClick} disabled={Boolean(disabledReason)}>{label}</Button>;
  if (!disabledReason) return button;
  return <Tooltip title={disabledReason}><span tabIndex={0} aria-label={`${label}: ${disabledReason}`}>{button}</span></Tooltip>;
}

export type DetailPageProps = Readonly<{
  /** Where Back goes; default the browser's previous page (keeping the list's search and page). */
  backTo?: string;
  backLabel?: string;
  hero: ReactNode;
  /** Tabs kept in `?selectedtab=`, only the active one rendered. */
  tabs?: readonly TabItem[];
  tabsLabel?: string;
  defaultTab?: string;
  /** Renders the active tab instead of `tabs[].content`. */
  renderTab?: (value: string) => ReactNode;
  /** A column at the right on wide screens (under the tabs on phones): next steps, owner, duplicates. */
  side?: ReactNode;
  /** Shown instead of the page while the record loads or when it failed. */
  loading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  children?: ReactNode;
}>;

/**
 * The page of one record: a Back button, the hero card, tabs in the URL (only the active one rendered) and an
 * optional side panel. Extra content (`children`) goes under the tabs.
 */
export function DetailPage({ backTo, backLabel = t('Back'), hero, tabs, tabsLabel = t('Sections'), defaultTab, renderTab, side, loading, error, onRetry, children }: DetailPageProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const back = () => {
    const state = location.state as { from?: string } | null;
    if (state?.from) navigate(state.from);
    else if (backTo) navigate(backTo);
    else navigate(-1);
  };

  return (
    <Stack spacing={1.5} sx={{ minWidth: 0 }}>
      <Box>
        <Button color="inherit" startIcon={<ArrowBack fontSize="small" />} onClick={back}>{backLabel}</Button>
      </Box>
      {loading && <Loading />}
      {!loading && error && <Problem error={error} retry={onRetry} />}
      {!loading && !error && (
        <>
          {hero}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: side ? 'minmax(0, 1fr) 320px' : 'minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
            <Stack spacing={2} sx={{ minWidth: 0 }}>
              {tabs && tabs.length > 0 && <UrlTabs items={tabs} label={tabsLabel} fallback={defaultTab}>{renderTab}</UrlTabs>}
              {children}
            </Stack>
            {side && <Stack component="aside" aria-label={t('Details')} spacing={2} sx={{ minWidth: 0 }}>{side}</Stack>}
          </Box>
        </>
      )}
    </Stack>
  );
}
