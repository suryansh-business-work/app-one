import AddIcon from '@mui/icons-material/Add';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import { Box, Button, Card, Chip, Link, Stack, Typography } from '@mui/material';
import type { ReactNode } from 'react';
import { ConnectionRow, type RowAction } from './ConnectionRow.tsx';
import { ProviderIcon } from './ProviderIcon.tsx';
import type { Connection, Provider, Slot } from './types.ts';

const AUTH_LABEL: Record<Provider['auth'], string> = { oauth: 'Sign in', key: 'API key', none: 'No key' };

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
          <Button size="small" startIcon={<AddIcon />} onClick={onConnect} aria-label={`Connect ${provider.name}`}>
            Connect
          </Button>
        )}
      </Stack>
    </Card>
  );
}

/** Which connection the slot uses, in a sentence. */
export function slotState(connections: Connection[]): { ok: boolean; text: string } {
  const used = connections.find((c) => c.inUse);
  if (used) return { ok: true, text: `Portals use ${used.name}.` };
  if (connections.length === 0) return { ok: false, text: 'Nothing connected yet.' };
  const chosen = connections.find((c) => c.isDefault);
  if (!chosen) return { ok: false, text: 'No default: switch one on or make one the default.' };
  return { ok: false, text: chosen.active ? `${chosen.name} is the default but is not working.` : `${chosen.name} is the default but is switched off.` };
}

type Props = Readonly<{
  slot: Slot;
  /** The providers offered here as cards. */
  providers: Provider[];
  /** Every provider, by id, for the connection rows. */
  known: Map<string, Provider>;
  connections: Connection[];
  canManage: boolean;
  busy: string | null;
  act: (c: Connection, action: RowAction) => void;
  onConnect: (p: Provider) => void;
  /** Extra content under the connections, like the map preview. */
  children?: ReactNode;
}>;

/** One slot: the connections that fill it (one is the default) and the providers that can. */
export function SlotPanel({ slot, providers, known, connections, canManage, busy, act, onConnect, children }: Props) {
  const state = slotState(connections);
  return (
    <Stack spacing={1.25} component="section" aria-label={slot.name}>
      <Box>
        <Stack direction="row" sx={{ alignItems: 'baseline', gap: 1, flexWrap: 'wrap' }}>
          <Typography variant="h3" component="h2">
            {slot.name}
          </Typography>
          <Typography variant="body2" color={state.ok ? 'success.main' : 'text.secondary'}>
            {state.text}
          </Typography>
        </Stack>
        <Typography variant="body2" color="text.secondary">
          {slot.summary} Only the default sends, and only while it is switched on.
        </Typography>
      </Box>
      {connections.length > 0 && (
        <Card variant="outlined">
          {connections.map((c) => (
            <ConnectionRow key={c.id} c={c} provider={known.get(c.provider)!} canManage={canManage} busy={busy === c.id} act={(action) => act(c, action)} />
          ))}
        </Card>
      )}
      {children}
      <Box sx={{ display: 'grid', gap: 1, gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))' }}>
        {providers.map((p) => (
          <ProviderCard key={p.id} provider={p} count={connections.filter((c) => c.provider === p.id).length} canManage={canManage} onConnect={() => onConnect(p)} />
        ))}
      </Box>
    </Stack>
  );
}
