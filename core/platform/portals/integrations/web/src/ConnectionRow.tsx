import MoreVertIcon from '@mui/icons-material/MoreVert';
import { Box, Button, Chip, CircularProgress, IconButton, Menu, MenuItem, Stack, Switch, Tooltip, Typography } from '@mui/material';
import { useState } from 'react';
import { ProviderIcon } from './ProviderIcon.tsx';
import type { Connection, Provider } from './types.ts';

/** What a row asks the page to do with its connection. */
export type RowAction = 'test' | 'authorize' | 'send' | 'upload' | 'edit' | 'remove' | 'default' | 'on' | 'off' | 'log' | 'download' | 'receive';

const STATUS: Record<Connection['status'], { label: string; color: 'success' | 'warning' | 'error' }> = {
  connected: { label: 'Connected', color: 'success' },
  'needs-authorization': { label: 'Needs authorization', color: 'warning' },
  error: { label: 'Error', color: 'error' },
};

/** Kinds of connection that only answer a test: nothing is sent through them from here. */
const TEST_ONLY = new Set<Provider['category']>(['maps', 'store', 'code', 'domains', 'analytics', 'search', 'verify']);

/** The one thing a connection can do besides a test: send, ask or upload. Maps, stores, code, DNS, analytics, search and email checks only test. */
export function primaryAction(provider: Provider): { action: RowAction; label: string } | null {
  if (provider.category === 'storage') return { action: 'upload', label: 'Upload' };
  if (provider.category === 'ai') return { action: 'send', label: 'Try a prompt' };
  return TEST_ONLY.has(provider.category) ? null : { action: 'send', label: 'Send test' };
}

/** The account a connection signed in as (email, page, channel), when the provider told us. */
function accountLabel(c: Connection): string | null {
  const a = c.account ?? {};
  const pick = ['email', 'page_name', 'username', 'name', 'channel_title'].map((k) => a[k]).find((v) => typeof v === 'string' && v);
  return (pick as string | undefined) ?? null;
}

/** Why a default is not what the portals use. */
function notInUse(c: Connection): string {
  if (!c.active) return 'Default, but switched off: nothing in this slot sends.';
  return 'Default, but not working: test it or fix its keys.';
}

export function ConnectionRow({ c, provider, canManage, busy, act }: Readonly<{ c: Connection; provider: Provider; canManage: boolean; busy: boolean; act: (action: RowAction) => void }>) {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const status = STATUS[c.status] ?? STATUS.error;
  const account = accountLabel(c);
  const needsAuth = provider.auth === 'oauth' && c.status !== 'connected';
  const primary = c.status === 'connected' ? primaryAction(provider) : null;
  const detail = c.statusMessage ?? c.lastTest?.message ?? null;
  const pick = (action: RowAction) => () => act(action);
  return (
    <Stack direction="row" sx={{ alignItems: 'center', gap: 1.25, px: 1.5, py: 1, opacity: c.active ? 1 : 0.7, '& + &': { borderTop: 1, borderColor: 'divider' } }}>
      <ProviderIcon provider={provider} />
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Stack direction="row" sx={{ alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
          <Typography variant="subtitle2" noWrap>
            {c.name}
          </Typography>
          {c.inUse ? (
            <Chip size="small" label="In use" color="success" sx={{ height: 20 }} />
          ) : (
            c.isDefault && (
              <Tooltip title={notInUse(c)}>
                <Chip size="small" label="Default" color="warning" variant="outlined" sx={{ height: 20 }} />
              </Tooltip>
            )
          )}
          {c.status !== 'connected' && <Chip size="small" label={status.label} color={status.color} variant="outlined" sx={{ height: 20 }} />}
          {!c.active && <Chip size="small" label="Off" variant="outlined" sx={{ height: 20 }} />}
        </Stack>
        <Typography variant="body2" color="text.secondary" noWrap title={detail ?? undefined}>
          {provider.name}
          {account && ` · ${account}`}
          {c.portals.length > 0 ? ` · ${c.portals.length} portal${c.portals.length === 1 ? '' : 's'}` : ' · every portal'}
          {detail && c.status !== 'connected' && ` · ${detail}`}
        </Typography>
      </Box>
      {busy && <CircularProgress size={16} />}
      {canManage && (
        <Stack direction="row" sx={{ gap: 0.5, flexShrink: 0, alignItems: 'center' }}>
          <Tooltip title={c.active ? 'On: it can send. Turn off to stop it without removing it.' : 'Off: nothing sends through it.'}>
            <Switch size="small" checked={c.active} onChange={(e) => act(e.target.checked ? 'on' : 'off')} disabled={busy} slotProps={{ input: { 'aria-label': `${c.name} switched on` } }} />
          </Tooltip>
          {!c.isDefault && (
            <Button size="small" onClick={pick('default')} disabled={busy} sx={{ display: { xs: 'none', md: 'inline-flex' } }}>
              Make default
            </Button>
          )}
          {needsAuth ? (
            <Button size="small" variant="contained" onClick={pick('authorize')} disabled={busy}>
              Authorize
            </Button>
          ) : (
            <Button size="small" variant="outlined" onClick={pick('test')} disabled={busy}>
              Test
            </Button>
          )}
          {primary && (
            <Button size="small" onClick={pick(primary.action)} disabled={busy} sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>
              {primary.label}
            </Button>
          )}
          <IconButton size="small" aria-label={`More for ${c.name}`} onClick={(e) => setMenu(e.currentTarget)}>
            <MoreVertIcon fontSize="small" />
          </IconButton>
          <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)} onClick={() => setMenu(null)}>
            <MenuItem onClick={pick('edit')}>Edit</MenuItem>
            {!c.isDefault && <MenuItem onClick={pick('default')}>Make default</MenuItem>}
            {primary && <MenuItem onClick={pick(primary.action)}>{primary.label}</MenuItem>}
            {provider.category === 'whatsapp' && <MenuItem onClick={pick('receive')}>Receive messages</MenuItem>}
            {provider.auth === 'oauth' && !needsAuth && <MenuItem onClick={pick('authorize')}>Authorize again</MenuItem>}
            <MenuItem onClick={pick('log')}>Test log</MenuItem>
            <MenuItem onClick={pick('download')}>Download</MenuItem>
            <MenuItem onClick={pick('remove')} sx={{ color: 'error.main' }}>
              Remove
            </MenuItem>
          </Menu>
        </Stack>
      )}
    </Stack>
  );
}
