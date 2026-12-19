/**
 * The keys of the organization's own apps: each opens policies to accept, reports of content, or blocked accounts. A
 * key is shown once, when it is made; afterwards only its ending is known. Owners and admins make and revoke them.
 */
import { Card, formatDateTime, FormCheckboxes, FormDialog, FormText, notifyError, notifySuccess, useApi, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { api, type ApiKey, type Opens } from './api.ts';
import { Confirm, Empty, Loading, Problem } from './common.tsx';
import { keySchema } from './schemas.ts';

const OPENS: Array<{ value: Opens; label: string }> = [
  { value: 'policies', label: 'Policies to accept' },
  { value: 'reports', label: 'Reports of content and their verdicts' },
  { value: 'blocks', label: 'Blocked accounts' },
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
                {OPENS.filter((o) => k.opens.includes(o.value)).map((o) => o.label).join(', ')} · made by {k.createdBy} · {k.usedAt ? `last used ${formatDateTime(k.usedAt)}` : 'never used'}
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
  const form = useSchemaForm(keySchema, { defaultValues: { name: '', opens: [] }, onSubmit: async (values) => onMade((await api.makeKey(org.slug, values)).key) });
  return (
    <FormDialog title="New key" submitLabel="Make the key" busyLabel="Making…" onClose={onClose} form={form}>
      <FormText name="name" label="Name" hint="What uses it, such as the shop app." />
      <FormCheckboxes name="opens" label="What it opens" options={OPENS} row={false} />
    </FormDialog>
  );
}
