import MoreHoriz from '@mui/icons-material/MoreHoriz';
import StarRounded from '@mui/icons-material/StarRounded';
import { Box, Button, Card, Chip, IconButton, ListItemText, Menu, MenuItem, Stack, Switch, Tooltip, Typography } from '@mui/material';
import { useState } from 'react';
import { envKeysFor, type EnvKey, type IntegrationDef } from '../../../server/catalog/index.ts';
import type { IntegrationState } from '../../../server/integrations.ts';
import { api } from '../../api.ts';
import { basePath, effectiveEnv, ENV_LABEL, testIntegration, type Target } from './api.ts';
import { BrandIcon } from './BrandIcon.tsx';

type Props = Readonly<{
  def: IntegrationDef; target: Target; state: IntegrationState;
  onChange: (state: IntegrationState) => void; onStates: (states: IntegrationState[]) => void;
  onConfigure: () => void; onHistory: () => void; onExport: () => void;
}>;

function EnvChip({ state, env }: Readonly<{ state: IntegrationState; env: EnvKey }>) {
  const { view, source } = effectiveEnv(state, env);
  const test = view?.lastTest;
  const label = `${ENV_LABEL[env]}${source === 'global' ? ' · global' : ''}`;
  const title = source === 'none' ? 'Not configured' : test ? `${test.level === 'success' ? 'Passed' : test.level === 'warning' ? 'Warning' : 'Failed'}: ${test.message}` : 'Configured, not tested';
  return (
    <Tooltip title={title}>
      <Chip size="small" label={label} color={test?.level ?? 'default'} variant={source === 'none' ? 'outlined' : 'filled'} sx={{ opacity: source === 'none' ? 0.6 : 1 }} />
    </Tooltip>
  );
}

/** One integration: brand, status per environment, Active switch, Default control, configure, test and more. */
export function IntegrationCard({ def, target, state, onChange, onStates, onConfigure, onHistory, onExport }: Props) {
  const [busy, setBusy] = useState<'active' | 'default' | 'test' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const envs = envKeysFor(def);
  const testable = envs.filter((env) => effectiveEnv(state, env).source !== 'none');

  const act = async (kind: 'active' | 'default' | 'test', task: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await task();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setBusy(null);
    }
  };

  const toggle = (enabled: boolean) => act('active', async () => {
    onChange(await api<IntegrationState>(`${basePath(target, def.id)}/enabled`, { method: 'PUT', body: { enabled } }));
  });
  const makeDefault = () => act('default', async () => {
    onStates(await api<IntegrationState[]>(`${basePath(target, def.id)}/default`, { method: 'PUT' }));
  });
  const testAll = () => act('test', async () => {
    let latest = state;
    for (const env of testable) latest = await testIntegration(target, def.id, env);
    onChange(latest);
  });

  return (
    <Card variant="outlined" sx={{ display: 'flex', flexDirection: 'column', p: 1.75, gap: 1.25, borderColor: state.inUse ? 'primary.main' : 'divider' }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
        <BrandIcon def={def} size={32} />
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap title={def.name}>{def.name}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ fontSize: 12.5, lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', minHeight: 36 }}>
            {def.description}
          </Typography>
        </Box>
        <Stack sx={{ alignItems: 'center', flexShrink: 0 }}>
          <Switch size="small" checked={state.enabled} onChange={(event) => void toggle(event.target.checked)} disabled={busy !== null}
            slotProps={{ input: { 'aria-label': `${def.name} active` } }} />
          <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1 }}>{state.enabled ? 'Active' : 'Off'}</Typography>
        </Stack>
      </Stack>
      <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5, alignItems: 'center' }}>
        {state.isDefault ? (
          <Tooltip title={state.enabled ? 'In use: the default and active integration of this slot.' : 'Default is off: nothing in this slot is used until it is turned on.'}>
            <Chip size="small" icon={<StarRounded />} color={state.enabled ? 'primary' : 'warning'} label={state.enabled ? 'Default' : 'Default · off'} />
          </Tooltip>
        ) : (
          <Button size="small" variant="text" startIcon={<StarRounded />} onClick={() => void makeDefault()} disabled={busy !== null} sx={{ py: 0, minHeight: 24 }}
            aria-label={`Make ${def.name} the default`}>
            {busy === 'default' ? 'Saving…' : 'Make default'}
          </Button>
        )}
        {def.requiredBy && <Chip size="small" variant="outlined" label="Required" />}
        {target.scope === 'app' && <Chip size="small" variant="outlined" label={state.mode === 'override' ? 'Custom' : 'Inherits global'} />}
        {envs.map((env) => <EnvChip key={env} state={state} env={env} />)}
      </Stack>
      {error && <Typography variant="caption" color="error" role="alert">{error}</Typography>}
      <Box sx={{ flexGrow: 1 }} />
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Button size="small" variant="contained" onClick={onConfigure}>Configure</Button>
        <Button size="small" variant="outlined" onClick={() => void testAll()} disabled={busy !== null || testable.length === 0}>{busy === 'test' ? 'Testing…' : 'Test connection'}</Button>
        <Box sx={{ flexGrow: 1 }} />
        <IconButton size="small" onClick={(event) => setMenu(event.currentTarget)} aria-label={`More actions for ${def.name}`} aria-haspopup="menu"><MoreHoriz fontSize="small" /></IconButton>
        <Menu anchorEl={menu} open={menu !== null} onClose={() => setMenu(null)}>
          <MenuItem onClick={() => { setMenu(null); onHistory(); }}><ListItemText primary="Test history" secondary="Every run of the last 180 days" /></MenuItem>
          <MenuItem onClick={() => { setMenu(null); onExport(); }}><ListItemText primary="Download settings" secondary="As a file, secrets optional" /></MenuItem>
        </Menu>
      </Stack>
    </Card>
  );
}
