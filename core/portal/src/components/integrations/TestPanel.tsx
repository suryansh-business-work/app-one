import { Alert, Box, Button, FormControlLabel, Stack, Switch, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import type { EnvKey, IntegrationDef } from '../../../server/catalog/index.ts';
import type { IntegrationState } from '../../../server/integrations.ts';
import { formatDateTime } from '../../dates.tsx';
import { effectiveEnv, ENV_LABEL, testIntegration, type Target } from './api.ts';

type Props = Readonly<{ def: IntegrationDef; target: Target; state: IntegrationState; env: EnvKey; onChange: (state: IntegrationState) => void }>;

/** Runs a connection test against the settings this environment actually uses (own or inherited). */
export function TestPanel({ def, target, state, env, onChange }: Props) {
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { view, source } = effectiveEnv(state, env);
  const ownResult = state.envs[env]?.lastTest;
  const result = ownResult ?? (source === 'global' ? view?.lastTest : null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      onChange(await testIntegration(target, def.id, env, inputs));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Test failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ mt: 2, pt: 2, borderTop: 1, borderColor: 'divider' }}>
      <Typography variant="subtitle2">Connection test · {ENV_LABEL[env]}</Typography>
      <Typography variant="caption" color="text.secondary">
        {source === 'none' && 'Save settings first.'}
        {source === 'global' && 'This app inherits the global settings; the test uses them.'}
        {source === 'own' && (target.scope === 'app' ? 'Tests this app’s settings, with blank fields filled from global.' : 'Tests the saved settings.')}
      </Typography>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mt: 1, alignItems: { sm: 'flex-start' } }}>
        {(def.testInputs ?? []).map((field) => (field.type === 'boolean' ? (
          <Box key={field.key} sx={{ flex: 1 }}>
            <FormControlLabel label={field.label} control={<Switch checked={inputs[field.key] === 'true'} onChange={(event) => setInputs({ ...inputs, [field.key]: event.target.checked ? 'true' : 'false' })} />} />
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>{field.help}</Typography>
          </Box>
        ) : (
          <TextField key={field.key} label={field.label} helperText={field.help} value={inputs[field.key] ?? ''} sx={{ flex: 1 }}
            onChange={(event) => setInputs({ ...inputs, [field.key]: event.target.value })} />
        )))}
        <Button variant="outlined" onClick={() => void run()} disabled={busy || source === 'none'} sx={{ flexShrink: 0 }}>{busy ? 'Testing…' : 'Test connection'}</Button>
      </Stack>
      {error && <Alert severity="error" sx={{ mt: 1.5 }}>{error}</Alert>}
      {result && (
        <Alert severity={result.level} sx={{ mt: 1.5, wordBreak: 'break-word' }}>
          {result.message} <Typography component="span" variant="caption" color="text.secondary">({formatDateTime(result.at)})</Typography>
        </Alert>
      )}
    </Box>
  );
}
