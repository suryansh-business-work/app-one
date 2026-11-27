import { Box, Button, Card, CardContent, Chip, Stack, Switch, Tooltip, Typography } from '@mui/material';
import { useState } from 'react';
import { envKeysFor, type EnvKey, type IntegrationDef } from '../../../server/catalog/index.ts';
import type { IntegrationState } from '../../../server/integrations.ts';
import { api } from '../../api.ts';
import { basePath, effectiveEnv, ENV_LABEL, testIntegration, type Target } from './api.ts';
import { BrandIcon } from './BrandIcon.tsx';

type Props = Readonly<{ def: IntegrationDef; target: Target; state: IntegrationState; onChange: (state: IntegrationState) => void; onConfigure: () => void }>;

function envChip(state: IntegrationState, env: EnvKey) {
  const { view, source } = effectiveEnv(state, env);
  const test = view?.lastTest;
  let color: 'default' | 'success' | 'warning' | 'error' = 'default';
  if (test) color = test.level;
  const label = `${ENV_LABEL[env]}${source === 'global' ? ' · global' : ''}`;
  const title = source === 'none' ? 'Not configured' : test?.message ?? 'Configured, not tested';
  return (
    <Tooltip key={env} title={title}>
      <Chip size="small" label={label} color={color} variant={source === 'none' ? 'outlined' : 'filled'} sx={{ opacity: source === 'none' ? 0.6 : 1 }} />
    </Tooltip>
  );
}

/** One integration as a tile: brand, status per environment, enable switch, configure and test. */
export function IntegrationTile({ def, target, state, onChange, onConfigure }: Props) {
  const [busy, setBusy] = useState(false);
  const envs = envKeysFor(def);
  const testable = envs.filter((env) => effectiveEnv(state, env).source !== 'none');

  const toggle = async (enabled: boolean) => {
    setBusy(true);
    try {
      onChange(await api<IntegrationState>(`${basePath(target, def.id)}/enabled`, { method: 'PUT', body: { enabled } }));
    } finally {
      setBusy(false);
    }
  };

  const testAll = async () => {
    setBusy(true);
    try {
      let latest = state;
      for (const env of testable) latest = await testIntegration(target, def.id, env);
      onChange(latest);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card sx={{ display: 'flex', flexDirection: 'column', opacity: state.enabled ? 1 : 0.85 }}>
      <CardContent sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <BrandIcon def={def} />
          <Box sx={{ flexGrow: 1, minWidth: 0 }}>
            <Typography sx={{ fontWeight: 600 }} noWrap>{def.name}</Typography>
            <Typography variant="caption" color="text.secondary">{def.category}{def.requiredBy ? ' · required' : ''}</Typography>
          </Box>
          <Tooltip title={state.enabled ? 'Enabled' : 'Disabled'}>
            <Switch checked={state.enabled} onChange={(event) => void toggle(event.target.checked)} disabled={busy} slotProps={{ input: { 'aria-label': `Enable ${def.name}` } }} />
          </Tooltip>
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', minHeight: 40 }}>
          {def.description}
        </Typography>
        <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', gap: 0.5 }}>
          {target.scope === 'app' && <Chip size="small" variant="outlined" label={state.mode === 'override' ? 'Custom' : 'Inherits global'} />}
          {envs.map((env) => envChip(state, env))}
        </Stack>
        <Box sx={{ flexGrow: 1 }} />
        <Stack direction="row" spacing={1}>
          <Button variant="contained" onClick={onConfigure}>Configure</Button>
          <Button variant="outlined" onClick={() => void testAll()} disabled={busy || testable.length === 0}>{busy ? 'Working…' : 'Test connection'}</Button>
        </Stack>
      </CardContent>
    </Card>
  );
}
