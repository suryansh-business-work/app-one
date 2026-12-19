import { SectionHeader, errorMessage, useApi, usePortal } from '@dashapp/platform-ui';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import { Alert, Box, Card, CircularProgress, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { assignPortal, connectionsPath, portalsPath } from './api.ts';
import type { ConnectionList, PortalUse, Registry, SlotUse } from './types.ts';

/** Every portal with the connection it sends through in each slot, and giving it another one. */
export function PortalsPage({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const registry = useApi<Registry>('/api/integrations/providers');
  const list = useApi<ConnectionList>(connectionsPath(org.slug));
  const map = useApi<{ portals: PortalUse[]; canManage: boolean }>(portalsPath(org.slug));
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  const error = registry.error ?? list.error ?? map.error;
  if (error) return <Alert severity="error">{errorMessage(error)}</Alert>;
  if (!registry.data || !list.data || !map.data) {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', py: 6 }}>
        <CircularProgress size={24} aria-label="Loading" />
      </Box>
    );
  }
  const { canManage, portals } = map.data;
  const { connections } = list.data;
  const slotName = new Map(registry.data.slots.map((s) => [s.id, s.name]));
  const nameOf = (slot: string) => slotName.get(slot) ?? slot;
  const q = query.trim().toLowerCase();
  const shown = portals.filter((p) => p.name.toLowerCase().includes(q));
  const none = portals.every((p) => p.slots.length === 0);

  async function assign(portal: PortalUse, slot: string, connection: string) {
    setBusy(true);
    try {
      await assignPortal(org.slug, { portal: portal.id, slot, connection });
      const to = connections.find((c) => c.id === connection)?.name ?? 'the default';
      setSaid({ ok: true, text: `${portal.name}: ${nameOf(slot)} goes through ${to}.` });
      map.reload();
      list.reload();
    } catch (err) {
      setSaid({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const field = (p: PortalUse, s: SlotUse) => {
    const inSlot = connections.filter((c) => c.slot === s.slot);
    const standard = inSlot.find((c) => c.isDefault);
    const value = s.kept && s.connection ? s.connection : '';
    const help = s.problem && (
      <Stack component="span" direction="row" sx={{ gap: 0.5, alignItems: 'center', color: 'warning.main' }}>
        <WarningAmberIcon sx={{ fontSize: 14 }} /> {s.problem}
      </Stack>
    );
    if (!canManage) {
      return (
        <Box key={s.slot}>
          <Typography variant="caption" color="text.secondary">
            {nameOf(s.slot)}
          </Typography>
          <Typography variant="body2">{s.name || 'Nothing'}</Typography>
          <Typography variant="caption">{help}</Typography>
        </Box>
      );
    }
    return (
      <TextField key={s.slot} select size="small" label={nameOf(s.slot)} value={value} disabled={busy} onChange={(e) => void assign(p, s.slot, e.target.value)} helperText={help} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
        <MenuItem value="" disabled={!standard}>
          {standard ? `Default (${standard.name})` : 'No default'}
        </MenuItem>
        {inSlot.map((c) => (
          <MenuItem key={c.id} value={c.id} disabled={!c.active}>
            {c.name}
            {!c.active && ' (off)'}
          </MenuItem>
        ))}
      </TextField>
    );
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What each portal sends through. A portal uses the default of each slot until you give it a connection of its own." />
      {said && (
        <Alert severity={said.ok ? 'success' : 'error'} onClose={() => setSaid(null)}>
          {said.text}
        </Alert>
      )}
      {none ? (
        <Typography color="text.secondary">Nothing is connected yet. Add a connection under Connections first.</Typography>
      ) : (
        <>
          <TextField size="small" label="Find a portal" value={query} onChange={(e) => setQuery(e.target.value)} sx={{ maxWidth: 420 }} />
          {shown.length === 0 && <Typography color="text.secondary">No such portal.</Typography>}
          {shown.map((p) => (
            <Card key={p.id} variant="outlined" component="section" aria-label={p.name} sx={{ p: 1.5 }}>
              <Typography variant="subtitle1" component="h2" sx={{ mb: 1 }}>
                {p.name}
              </Typography>
              <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fill, minmax(min(220px, 100%), 1fr))', alignItems: 'start' }}>{p.slots.map((s) => field(p, s))}</Box>
            </Card>
          ))}
        </>
      )}
    </Stack>
  );
}
