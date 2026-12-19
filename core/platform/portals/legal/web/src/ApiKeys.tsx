/**
 * The keys of the organization's own apps: each opens policies to accept, reports of content, or blocked accounts. A
 * key is shown once, when it is made; afterwards only its ending is known. Owners and admins make and revoke them.
 */
import { Card, check, FormDialog, formatDateTime, notifyError, notifySuccess, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { api, type ApiKey, type Opens } from './api.ts';
import { Confirm, Empty, Loading, Problem, useDraft } from './common.tsx';
import { keySchema } from './schemas.ts';

const OPENS: Array<[Opens, string]> = [
  ['policies', 'Policies to accept'],
  ['reports', 'Reports of content and their verdicts'],
  ['blocks', 'Blocked accounts'],
];

export function ApiKeys() {
  const { org } = usePortal();
  const loaded = useApi<{ keys: ApiKey[] }>(api.keys(org.slug));
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState('');
  const [revoking, setRevoking] = useState<ApiKey | null>(null);
  const keys = loaded.data?.keys ?? [];
  const copy = () => navigator.clipboard.writeText(made).then(
    () => notifySuccess('Key copied.'),
    () => notifyError('Could not copy it. Select the key and copy it.'),
  );
  return (
    <Card title="Keys for your apps" action={<Button variant="outlined" color="inherit" onClick={() => setMaking(true)}>New key</Button>}>
      <Stack spacing={1.5} sx={{ maxWidth: 840 }}>
        <Typography variant="body2" color="text.secondary">
          With a key, the server of your own app asks which policies a person still has to accept, reports content, hears what became of it, and writes down who blocked whom. Never put a key into the app itself.
        </Typography>
        {made && (
          <Alert severity="success" onClose={() => setMade('')}>
            This is the only time the key is shown: <Box component="code" sx={{ overflowWrap: 'anywhere' }}>{made}</Box>
            <div><Button color="inherit" onClick={() => void copy()}>Copy</Button></div>
          </Alert>
        )}
        {loaded.error && <Problem error={loaded.error} retry={loaded.reload} />}
        {!loaded.data && !loaded.error && <Loading />}
        {loaded.data && keys.length === 0 && <Empty>No keys yet.</Empty>}
        {keys.map((k) => (
          <Stack key={k.id} direction="row" sx={{ gap: 1, alignItems: 'center', justifyContent: 'space-between' }}>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{k.name} <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 400 }}>…{k.ending}</Box></Typography>
              <Typography variant="caption" color="text.secondary" component="div">
                {OPENS.filter(([o]) => k.opens.includes(o)).map(([, label]) => label).join(', ')} · made by {k.createdBy} · {k.usedAt ? `last used ${formatDateTime(k.usedAt)}` : 'never used'}
              </Typography>
            </Box>
            <Button color="error" aria-label={`Revoke ${k.name}`} onClick={() => setRevoking(k)}>Revoke</Button>
          </Stack>
        ))}
      </Stack>
      {making && <NewKey onClose={() => setMaking(false)} onMade={(key) => { setMaking(false); setMade(key); loaded.reload(); }} />}
      {revoking && (
        <Confirm
          title={`Revoke ${revoking.name}?`} confirmLabel="Revoke" danger onClose={() => setRevoking(null)}
          onConfirm={async () => { await api.revokeKey(org.slug, revoking.id); setRevoking(null); loaded.reload(); }}
        >
          Apps that use this key stop working at once. This cannot be undone.
        </Confirm>
      )}
    </Card>
  );
}

function NewKey({ onClose, onMade }: Readonly<{ onClose: () => void; onMade: (key: string) => void }>) {
  const { org } = usePortal();
  const { draft, errors, setErrors, put, text } = useDraft<{ name: string; opens: Opens[] }>({ name: '', opens: [] });
  return (
    <FormDialog
      title="New key" submitLabel="Make the key" busyLabel="Making…" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(keySchema, draft);
        setErrors(checked.errors);
        if (checked.ok) onMade((await api.makeKey(org.slug, checked.value)).key);
      }}
    >
      {text('name', 'Name', { helperText: 'What uses it, such as the shop app.' })}
      <Stack component="fieldset" sx={{ border: 0, m: 0, p: 0 }}>
        <Typography component="legend" variant="body2" color="text.secondary">What it opens</Typography>
        {OPENS.map(([value, label]) => (
          <FormControlLabel
            key={value} label={label}
            control={<Checkbox checked={draft.opens.includes(value)} onChange={(e) => put('opens', e.target.checked ? [...draft.opens, value] : draft.opens.filter((o) => o !== value))} />}
          />
        ))}
        {errors.opens && <FormHelperText error>{errors.opens}</FormHelperText>}
      </Stack>
    </FormDialog>
  );
}
