import { SectionHeader, errorMessage, useApi, usePortal } from '@dashapp/platform-ui';
import AddIcon from '@mui/icons-material/Add';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import StarIcon from '@mui/icons-material/Star';
import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Link,
  Menu,
  MenuItem,
  Snackbar,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { useEffect, useMemo, useState } from 'react';
import { authorize, connectionsPath, deleteConnection, testConnection } from './api.ts';
import { ConnectDialog } from './ConnectDialog.tsx';
import { MapPreview } from './MapPreview.tsx';
import { ProviderIcon } from './ProviderIcon.tsx';
import { SendTestDialog } from './SendTestDialog.tsx';
import type { CategoryId, Connection, ConnectionList, Provider, Registry } from './types.ts';

const STATUS: Record<Connection['status'], { label: string; color: 'success' | 'warning' | 'error' }> = {
  connected: { label: 'Connected', color: 'success' },
  'needs-authorization': { label: 'Needs authorization', color: 'warning' },
  error: { label: 'Error', color: 'error' },
};

const AUTH_LABEL: Record<Provider['auth'], string> = { oauth: 'Sign in', key: 'API key', none: 'No key' };

/** The account a connection signed in as (email, page, channel), when the provider told us. */
function accountLabel(c: Connection): string | null {
  const a = c.account ?? {};
  const pick = ['email', 'page_name', 'username', 'name', 'channel_title'].map((k) => a[k]).find((v) => typeof v === 'string' && v);
  return (pick as string | undefined) ?? null;
}

type Dialogs =
  | { kind: 'connect'; provider: Provider; connection?: Connection }
  | { kind: 'send'; provider: Provider; connection: Connection }
  | { kind: 'delete'; connection: Connection }
  | null;

/** Reads `?connected=` / `?error=` left by the OAuth callback, then removes them from the address bar. */
function useReturnNotice(): { ok: boolean; text: string } | null {
  const [notice] = useState(() => {
    const q = new URLSearchParams(window.location.search);
    const error = q.get('error');
    if (error !== null) return { ok: false, text: error || 'Authorization failed.' };
    if (q.has('connected')) return { ok: true, text: 'Authorized. The connection is ready.' };
    return null;
  });
  useEffect(() => {
    if (notice) window.history.replaceState(null, '', window.location.pathname);
  }, [notice]);
  return notice;
}

function ConnectionRow({
  c,
  provider,
  canManage,
  busy,
  onTest,
  onAuthorize,
  onSend,
  onEdit,
  onDelete,
}: Readonly<{
  c: Connection;
  provider: Provider;
  canManage: boolean;
  busy: boolean;
  onTest: () => void;
  onAuthorize: () => void;
  onSend: () => void;
  onEdit: () => void;
  onDelete: () => void;
}>) {
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const status = STATUS[c.status] ?? STATUS.error;
  const account = accountLabel(c);
  const needsAuth = provider.auth === 'oauth' && c.status !== 'connected';
  const canSend = provider.category !== 'maps' && c.status === 'connected';
  const detail = c.statusMessage ?? c.lastTest?.message ?? null;
  return (
    <Stack direction="row" sx={{ alignItems: 'center', gap: 1.25, px: 1.5, py: 1, '& + &': { borderTop: 1, borderColor: 'divider' } }}>
      <ProviderIcon provider={provider} />
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Stack direction="row" sx={{ alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
          <Typography variant="subtitle2" noWrap>
            {c.name}
          </Typography>
          {c.isDefault && (
            <Tooltip title="Default for this channel">
              <StarIcon sx={{ fontSize: 15, color: 'warning.main' }} aria-label="Default" />
            </Tooltip>
          )}
          <Chip size="small" label={status.label} color={status.color} variant="outlined" sx={{ height: 20 }} />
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
        <Stack direction="row" sx={{ gap: 0.5, flexShrink: 0 }}>
          {needsAuth ? (
            <Button size="small" variant="contained" onClick={onAuthorize} disabled={busy}>
              Authorize
            </Button>
          ) : (
            <Button size="small" variant="outlined" onClick={onTest} disabled={busy}>
              Test
            </Button>
          )}
          {canSend && (
            <Button size="small" onClick={onSend} disabled={busy} sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>
              Send test
            </Button>
          )}
          <IconButton size="small" aria-label={`More for ${c.name}`} onClick={(e) => setMenu(e.currentTarget)}>
            <MoreVertIcon fontSize="small" />
          </IconButton>
          <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)} onClick={() => setMenu(null)}>
            <MenuItem onClick={onEdit}>Edit</MenuItem>
            {canSend && <MenuItem onClick={onSend}>Send test</MenuItem>}
            {provider.auth === 'oauth' && !needsAuth && <MenuItem onClick={onAuthorize}>Authorize again</MenuItem>}
            <MenuItem onClick={onDelete} sx={{ color: 'error.main' }}>
              Remove
            </MenuItem>
          </Menu>
        </Stack>
      )}
    </Stack>
  );
}

function ProviderCard({ provider, count, canManage, onConnect }: Readonly<{ provider: Provider; count: number; canManage: boolean; onConnect: () => void }>) {
  return (
    <Card variant="outlined" sx={{ p: 1.25, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
        <ProviderIcon provider={provider} size={26} />
        <Typography variant="subtitle2" sx={{ flexGrow: 1, minWidth: 0 }} noWrap title={provider.name}>
          {provider.name}
        </Typography>
        {count > 0 && <Chip size="small" label={count} color="success" sx={{ height: 18, fontSize: 11 }} aria-label={`${count} connected`} />}
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
        {provider.summary}
      </Typography>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
        <Typography variant="caption" color="text.secondary" sx={{ flexGrow: 1 }}>
          {AUTH_LABEL[provider.auth]} ·{' '}
          <Link href={provider.docs} target="_blank" rel="noopener noreferrer" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}>
            Docs <OpenInNewIcon sx={{ fontSize: 12 }} />
          </Link>
        </Typography>
        {canManage && (
          <Button size="small" startIcon={<AddIcon />} onClick={onConnect}>
            Connect
          </Button>
        )}
      </Stack>
    </Card>
  );
}

/** Every provider the organization can connect, and the connections it has, grouped by channel. */
export function Connections({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const registry = useApi<Registry>('/api/integrations/providers');
  const list = useApi<ConnectionList>(connectionsPath(org.slug));
  const notice = useReturnNotice();
  const [category, setCategory] = useState<CategoryId | 'all'>('all');
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(notice);
  const [mapVersion, setMapVersion] = useState(0);

  const providers = useMemo(() => new Map((registry.data?.providers ?? []).map((p) => [p.id, p])), [registry.data]);
  const connections = list.data?.connections ?? [];
  const canManage = list.data?.canManage ?? false;
  const categories = registry.data?.categories ?? [];
  const inCategory = (p: Provider) => category === 'all' || p.category === category;
  // A connection to a provider the registry no longer lists is not shown.
  const shownConnections = connections.flatMap((c) => {
    const provider = providers.get(c.provider);
    return provider && inCategory(provider) ? [{ c, provider }] : [];
  });
  const shownProviders = (registry.data?.providers ?? []).filter(inCategory);
  const connectedIn = (id: CategoryId) => connections.filter((c) => providers.get(c.provider)?.category === id && c.status === 'connected').length;

  const refresh = () => {
    list.reload();
    setMapVersion((v) => v + 1);
  };

  async function run(id: string, action: () => Promise<{ ok: boolean; text: string } | void>) {
    setBusy(id);
    try {
      const result = await action();
      if (result) setToast(result);
    } catch (err) {
      setToast({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(null);
      refresh();
    }
  }

  const test = (c: Connection) =>
    run(c.id, async () => {
      const res = await testConnection(org.slug, c.id);
      return { ok: res.ok, text: res.message };
    });
  const startAuthorize = (c: Connection) => run(c.id, () => authorize(org.slug, c.id));

  if (registry.error || list.error) {
    return <Alert severity="error">{errorMessage(registry.error ?? list.error)}</Alert>;
  }
  if (!registry.data || !list.data) {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}>
        <CircularProgress size={24} />
      </Box>
    );
  }

  const current = dialog && 'provider' in dialog ? dialog.provider : null;

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Connect a provider once. Every portal in this organization sends messages, calls and posts through it." />

      <Stack direction="row" sx={{ gap: 0.75, flexWrap: 'wrap' }} role="tablist" aria-label="Channel">
        <Chip label="All" role="tab" aria-selected={category === 'all'} color={category === 'all' ? 'primary' : 'default'} variant={category === 'all' ? 'filled' : 'outlined'} onClick={() => setCategory('all')} />
        {categories.map((cat) => {
          const n = connectedIn(cat.id);
          return (
            <Tooltip key={cat.id} title={cat.summary}>
              <Chip
                role="tab"
                aria-selected={category === cat.id}
                label={n ? `${cat.name} · ${n}` : cat.name}
                color={category === cat.id ? 'primary' : 'default'}
                variant={category === cat.id ? 'filled' : 'outlined'}
                onClick={() => setCategory(cat.id)}
              />
            </Tooltip>
          );
        })}
      </Stack>

      <Box>
        <Typography variant="h3" component="h2" sx={{ mb: 0.75 }}>
          Your connections
        </Typography>
        {shownConnections.length === 0 ? (
          <Card variant="outlined" sx={{ px: 1.5, py: 2 }}>
            <Typography variant="body2" color="text.secondary">
              {canManage ? 'Nothing connected here yet. Pick a provider below.' : 'Nothing connected here yet. Ask an organization owner or admin to connect a provider.'}
            </Typography>
          </Card>
        ) : (
          <Card variant="outlined">
            {shownConnections.map(({ c, provider }) => (
              <ConnectionRow
                key={c.id}
                c={c}
                provider={provider}
                canManage={canManage}
                busy={busy === c.id}
                onTest={() => test(c)}
                onAuthorize={() => startAuthorize(c)}
                onSend={() => setDialog({ kind: 'send', provider, connection: c })}
                onEdit={() => setDialog({ kind: 'connect', provider, connection: c })}
                onDelete={() => setDialog({ kind: 'delete', connection: c })}
              />
            ))}
          </Card>
        )}
      </Box>

      {(category === 'all' || category === 'maps') && <MapPreview org={org.slug} version={mapVersion} />}

      <Box>
        <Typography variant="h3" component="h2" sx={{ mb: 0.75 }}>
          Providers
        </Typography>
        <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
          {shownProviders.map((p) => (
            <ProviderCard
              key={p.id}
              provider={p}
              count={connections.filter((c) => c.provider === p.id && c.status === 'connected').length}
              canManage={canManage}
              onConnect={() => setDialog({ kind: 'connect', provider: p })}
            />
          ))}
        </Box>
      </Box>

      {dialog?.kind === 'connect' && current && (
        <ConnectDialog
          org={org.slug}
          provider={current}
          category={categories.find((cat) => cat.id === current.category)}
          redirectUri={registry.data.redirectUri}
          connection={dialog.connection}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            setDialog(null);
            // Sign-in providers go to their consent screen; everything else is checked with the provider straight away.
            if (saved.status === 'needs-authorization' && current.auth === 'oauth') {
              void startAuthorize(saved);
            } else {
              void test(saved);
            }
          }}
        />
      )}
      {dialog?.kind === 'send' && (
        <SendTestDialog org={org.slug} connection={dialog.connection} provider={dialog.provider} onClose={() => setDialog(null)} onSent={refresh} />
      )}
      {dialog?.kind === 'delete' && (
        <Dialog open onClose={() => setDialog(null)} maxWidth="xs" fullWidth>
          <DialogTitle>Remove {dialog.connection.name}?</DialogTitle>
          <DialogContent>
            <Typography variant="body2" color="text.secondary">
              Its keys are deleted. Portals that send through it will use another connection on the same channel, or fail until you add one. Past deliveries stay in the log.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDialog(null)}>Cancel</Button>
            <Button
              color="error"
              variant="contained"
              onClick={() => {
                const c = dialog.connection;
                setDialog(null);
                void run(c.id, async () => {
                  await deleteConnection(org.slug, c.id);
                  return { ok: true, text: `${c.name} removed.` };
                });
              }}
            >
              Remove
            </Button>
          </DialogActions>
        </Dialog>
      )}
      <Snackbar open={!!toast} autoHideDuration={6000} onClose={() => setToast(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
        {toast ? (
          <Alert severity={toast.ok ? 'success' : 'error'} onClose={() => setToast(null)} variant="filled" sx={{ maxWidth: 560 }}>
            {toast.text}
          </Alert>
        ) : undefined}
      </Snackbar>
    </Stack>
  );
}

