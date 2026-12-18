import { canManage, Card, check, errorMessage, FormDialog, moduleApi, request, ScrollBox, SectionHeader, StatusChip, usePortal, useApi, z, type RecordPage } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { analyticsApi, type IngestKey } from './api.ts';
import { when } from './format.ts';
import { Loaded, Records } from './Shared.tsx';
import { TrackingSettings } from './TrackingSettings.tsx';

export const keySchema = z.object({ sourceId: z.string().min(1, 'Choose a source') });

/** The request an app sends, with this portal's address. */
export function sample(origin: string, key: string): string {
  return `curl -X POST ${origin}/api/analytics/ingest \\
  -H 'content-type: application/json' \\
  -H 'x-portal-request: 1' \\
  -H 'x-analytics-key: ${key}' \\
  -d '{"deviceId":"device-123","events":[{"eventName":"screen_view","clientEventId":"8f0c…","sessionId":"s-1","occurredAt":"2026-12-12T10:00:00Z","platform":"web","screenName":"Home"}]}'`;
}

/** The tag a website puts on every page. */
export const tag = (origin: string, key: string) => `<script defer src="${origin}/tracker.js" data-key="${key}"></script>`;

const code = { m: 0, mt: 1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '0.8125rem' } as const;

function NewKey({ sources, onDone, onClose }: Readonly<{ sources: RecordPage['items']; onDone: (key: IngestKey) => void; onClose: () => void }>) {
  const { org } = usePortal();
  const [sourceId, setSourceId] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const submit = async () => {
    const parsed = check(keySchema, { sourceId });
    setErrors(parsed.errors);
    if (!parsed.ok) return;
    onDone(await request<IngestKey>(analyticsApi(org.slug, 'keys'), { method: 'POST', body: parsed.value }));
  };
  return (
    <FormDialog title="New ingestion key" description="The key is shown once. A website's key works only from the domain written on its source." submitLabel="Create key" onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}>
      <TextField select label="Source" value={sourceId} onChange={(e) => setSourceId(e.target.value)} error={!!errors.sourceId} helperText={errors.sourceId}>
        {sources.map((s) => <MenuItem key={s.id} value={s.id}>{String(s.values.name ?? s.id)}</MenuItem>)}
      </TextField>
    </FormDialog>
  );
}

function Keys() {
  const { org } = usePortal();
  const keys = useApi<{ keys: IngestKey[] }>(analyticsApi(org.slug, 'keys'));
  const sources = useApi<RecordPage>(`${moduleApi(org.slug, 'sources')}?pageSize=100`);
  const [adding, setAdding] = useState(false);
  const [made, setMade] = useState<IngestKey | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const sourceName = (id: string) => String(sources.data?.items.find((s) => s.id === id)?.values.name ?? 'Deleted source');
  const revoke = async (k: IngestKey) => {
    if (!window.confirm(`Revoke ${k.prefix}…? Apps using it stop sending at once.`)) return;
    setProblem(null);
    try {
      await request(analyticsApi(org.slug, `keys/${encodeURIComponent(k.id)}/revoke`), { method: 'POST' });
    } catch (error) {
      setProblem(errorMessage(error));
    }
    keys.reload();
  };
  return (
    <Card title="Ingestion keys" action={<Button variant="contained" color="inherit" onClick={() => setAdding(true)} disabled={!sources.data?.items.length}>New key</Button>}>
      <Stack spacing={1.5}>
        {made?.key && (
          <Alert severity="success" onClose={() => setMade(null)}>
            <Typography variant="body2">Copy this key now: it will not be shown again.</Typography>
            <Box component="pre" sx={code} aria-label="New key">{made.key}</Box>
            <Typography variant="body2" sx={{ mt: 1 }}>For a website, put this tag on every page:</Typography>
            <Box component="pre" sx={code} aria-label="Website tag">{tag(window.location.origin, made.key)}</Box>
            <Typography variant="body2" sx={{ mt: 1 }}>From an app or a server, send events yourself:</Typography>
            <Box component="pre" sx={code} aria-label="Example request">{sample(window.location.origin, made.key)}</Box>
          </Alert>
        )}
        {problem && <Alert severity="error">{problem}</Alert>}
        {sources.data && sources.data.items.length === 0 && <Typography variant="body2" color="text.secondary">Add a source below first: a key belongs to one app or website.</Typography>}
        <Loaded state={keys}>
          {(d) => d.keys.length === 0 ? (
            <Typography variant="body2" color="text.secondary">No keys yet.</Typography>
          ) : (
            <ScrollBox label="Keys">
              <Table size="small" aria-label="Keys">
                <TableHead>
                  <TableRow><TableCell>Key</TableCell><TableCell>Source</TableCell><TableCell>Created</TableCell><TableCell>Last used</TableCell><TableCell>Status</TableCell><TableCell /></TableRow>
                </TableHead>
                <TableBody>
                  {d.keys.map((k) => (
                    <TableRow key={k.id}>
                      <TableCell sx={{ fontFamily: 'monospace' }}>{k.prefix}…</TableCell>
                      <TableCell>{sourceName(k.sourceId)}</TableCell>
                      <TableCell>{when(k.createdAt)}<Typography variant="caption" component="div" color="text.secondary">{k.createdBy}</Typography></TableCell>
                      <TableCell>{when(k.lastUsedAt)}</TableCell>
                      <TableCell><StatusChip label={k.revokedAt ? 'Revoked' : 'Active'} tone={k.revokedAt ? 'neutral' : 'good'} /></TableCell>
                      <TableCell align="right">{!k.revokedAt && <Button size="small" color="error" onClick={() => void revoke(k)}>Revoke</Button>}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          )}
        </Loaded>
      </Stack>
      {adding && sources.data && (
        <NewKey
          sources={sources.data.items}
          onClose={() => setAdding(false)}
          onDone={(k) => {
            setAdding(false);
            setMade(k);
            keys.reload();
          }}
        />
      )}
    </Card>
  );
}

/** Tracking setup: the apps and websites that send events, their keys, and how to send. */
export function Tracking({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const manager = canManage(session, org);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The websites and apps that send events, and their keys." />
      <Card title="How to send events">
        <Stack spacing={1}>
          <Typography variant="body2" component="div">
            <strong>Websites:</strong> add a source with the site’s domain, make a key, and put one tag on every page. It counts visits, pages, clicks and errors by itself, also in single-page apps.
            <Box component="pre" sx={code} aria-label="Website tag example">{tag(window.location.origin, 'your key')}</Box>
          </Typography>
          <Typography variant="body2">
            Call <code>{"dashapp.track('purchase', { value: 499 })"}</code> for events of your own and <code>{"dashapp.identify('customer-17')"}</code> once a person signs in.
            Add <code>data-consent=&quot;required&quot;</code> to the tag to wait for <code>dashapp.consent(true)</code>. Browsers that ask not to be tracked never are, and no cookie or address is kept.
          </Typography>
          <Typography variant="body2">
            <strong>Apps and servers</strong> send events to <code>POST /api/analytics/ingest</code> with an ingestion key in the <code>x-analytics-key</code> header and <code>x-portal-request: 1</code>.
            Send up to 50 events at a time; each needs <code>eventName</code> (snake_case), <code>clientEventId</code> (unique per device, so a retry is stored once), <code>sessionId</code> and <code>occurredAt</code>.
          </Typography>
          <Typography variant="body2">
            Send <code>screen_view</code> with <code>screenName</code> when a screen opens, <code>element_click</code> with <code>elementId</code> or <code>elementName</code> on a click,
            <code> sign_up</code> when someone signs up and <code>purchase</code> when they buy. Add <code>userId</code> once a person signs in. Personal data in properties (emails, phone numbers, card numbers, passwords) is dropped before it is stored.
          </Typography>
        </Stack>
      </Card>
      <TrackingSettings />
      {manager ? <Keys /> : <Alert severity="info">Only owners and admins can see and create ingestion keys.</Alert>}
      <Records id="sources" title="Sources" />
    </Stack>
  );
}
