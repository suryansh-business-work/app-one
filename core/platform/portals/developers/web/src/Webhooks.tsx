/**
 * Webhooks: addresses that get the portals' events as they happen. Each delivery is signed with a secret that is shown
 * once. A webhook can be tested, paused, changed, given a new secret and deleted.
 */
import {
  Card, check, CodeBlock, Empty, FormDialog, KeyValues, listQuery, Loading, moduleApi, notifySuccess, Problem, SectionHeader, sectionPath, useApi, useConfirm, usePortal, withQuery,
  type PortalRecord, type RecordPage,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { changeWebhook, createWebhook, deleteWebhook, list, newWebhookSecret, str, testWebhook, type WebhookTest } from './api.ts';
import { ReadOnly, SecretDialog, State, tried, useManager, when, WithCatalogue } from './common.tsx';
import { EventPicker } from './EventPicker.tsx';
import { webhookSchema, type WebhookDraft } from './schemas.ts';

const VERIFY = `// Node.js: body is the text exactly as it arrived
const [t, v1] = signature.split(',').map((part) => part.split('=')[1]);
const expected = crypto.createHmac('sha256', secret).update(\`\${t}.\${body}\`).digest('hex');
const genuine = v1.length === expected.length && crypto.timingSafeEqual(Buffer.from(v1), Buffer.from(expected));
const fresh = Math.abs(Date.now() / 1000 - Number(t)) < 300;`;

type Acts = Record<'test' | 'edit' | 'pause' | 'renew' | 'remove', (hook: PortalRecord) => void>;

function HookCard({ hook, busy, acts }: Readonly<{ hook: PortalRecord; busy: string | null; acts: Acts | null }>) {
  const { org } = usePortal();
  const v = hook.values;
  const waiting = busy !== null;
  return (
    <Card title={str(v.name)} action={<State value={str(v.status)} />}>
      <Stack spacing={1.5} role="group" aria-label={str(v.name)}>
        <Typography variant="body2" sx={{ fontFamily: 'monospace', overflowWrap: 'anywhere' }}>{str(v.url)}</Typography>
        <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}>{list(v.events).map((e) => <Chip key={e} size="small" label={e} />)}</Stack>
        <KeyValues
          columns={4}
          items={[['Last arrived', when(str(v.lastSuccessAt))], ['Last failed', when(str(v.lastFailureAt))], ['Failures in a row', String(v.failures ?? 0)], ['Secret', str(v.secretHint)]]}
        />
        {v.status === 'failing' && <Alert severity="warning">{str(v.lastError)}</Alert>}
        {acts && (
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
            <Button size="small" variant="outlined" color="inherit" disabled={waiting} onClick={() => acts.test(hook)}>{busy === hook.id ? 'Working…' : 'Send a test'}</Button>
            <Button size="small" color="inherit" disabled={waiting} onClick={() => acts.edit(hook)}>Edit</Button>
            <Button size="small" color="inherit" disabled={waiting} onClick={() => acts.pause(hook)}>{v.status === 'paused' ? 'Start again' : 'Pause'}</Button>
            <Button size="small" color="inherit" disabled={waiting} onClick={() => acts.renew(hook)}>New secret</Button>
            <Button size="small" color="inherit" component={Link} to={`${sectionPath(org.slug, 'webhook-deliveries')}?webhook=${hook.id}`}>Deliveries</Button>
            <Button size="small" color="error" disabled={waiting} onClick={() => acts.remove(hook)}>Delete</Button>
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

export function Webhooks({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const confirm = useConfirm();
  const hooks = useApi<RecordPage>(withQuery(moduleApi(org.slug, 'webhooks'), listQuery({ sort: { field: 'name', dir: 'asc' }, page: 1, pageSize: 100 })));
  const [form, setForm] = useState<PortalRecord | 'new' | null>(null);
  const [secret, setSecret] = useState<{ title: string; secret: string } | null>(null);
  const [tested, setTested] = useState<{ name: string; result: WebhookTest } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (hook: PortalRecord, action: () => Promise<void>) => {
    setBusy(hook.id);
    await tried(action);
    setBusy(null);
    hooks.reload();
  };
  const renew = async (hook: PortalRecord) => {
    const message = 'The next deliveries are signed with the new secret. Put it into your app right away.';
    if (!(await confirm({ title: `New secret for “${str(hook.values.name)}”?`, message, confirmLabel: 'Make a new secret', destructive: true }))) return;
    await run(hook, async () => setSecret({ title: 'New signing secret', secret: (await newWebhookSecret(org.slug, hook.id)).secret }));
  };
  const remove = async (hook: PortalRecord) => {
    if (!(await confirm({ title: `Delete “${str(hook.values.name)}”?`, message: 'Its address gets nothing any more.', confirmLabel: 'Delete webhook', destructive: true }))) return;
    await run(hook, async () => {
      await deleteWebhook(org.slug, hook.id);
      notifySuccess('The webhook is deleted.');
    });
  };
  const acts: Acts = {
    test: (hook) => void run(hook, async () => setTested({ name: str(hook.values.name), result: await testWebhook(org.slug, hook.id) })),
    edit: setForm,
    pause: (hook) => void run(hook, async () => {
      const status = hook.values.status === 'paused' ? 'active' : 'paused';
      await changeWebhook(org.slug, hook.id, { status, version: hook.version });
      notifySuccess(status === 'paused' ? 'The webhook is paused.' : 'The webhook gets events again.');
    }),
    renew: (hook) => void renew(hook),
    remove: (hook) => void remove(hook),
  };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Send what happens in the portals to your own apps. Every delivery is signed, and tried again when it fails."
        actions={manager && <Button variant="contained" color="inherit" onClick={() => setForm('new')}>New webhook</Button>}
      />
      {!manager && <ReadOnly what="make, change or test webhooks" />}
      {hooks.error && <Problem error={hooks.error} retry={hooks.reload} />}
      {!hooks.data && !hooks.error && <Loading />}
      {hooks.data?.items.length === 0 && <Empty>No webhooks yet. Make one to get events in your own app.</Empty>}
      {hooks.data?.items.map((hook) => <HookCard key={hook.id} hook={hook} busy={busy} acts={manager ? acts : null} />)}
      <Card title="Is it really from us?">
        <Stack spacing={1}>
          <Typography variant="body2">
            Each delivery carries <code>x-dashapp-signature: t=&lt;seconds&gt;,v1=&lt;hex&gt;</code>: the HMAC-SHA256 of the time, a dot and the body, made with your signing secret. Check it, refuse old
            times, and answer with any 2xx within 10 seconds. The same event can arrive twice; <code>x-dashapp-event-id</code> tells you.
          </Typography>
          <CodeBlock label="Check a signature" text={VERIFY} />
        </Stack>
      </Card>
      {form && (
        <WebhookForm
          hook={form === 'new' ? null : form}
          onClose={() => setForm(null)}
          onDone={(made) => {
            setForm(null);
            if (made) setSecret({ title: 'Webhook created', secret: made });
            else notifySuccess('The webhook is saved.');
            hooks.reload();
          }}
        />
      )}
      {secret && (
        <SecretDialog title={secret.title} label="Signing secret" secret={secret.secret} onClose={() => setSecret(null)}>
          Your app needs it to check that a delivery is genuine. Keep it like a password.
        </SecretDialog>
      )}
      {tested && <TestDialog name={tested.name} result={tested.result} onClose={() => setTested(null)} />}
    </Stack>
  );
}

function TestDialog({ name, result, onClose }: Readonly<{ name: string; result: WebhookTest; onClose: () => void }>) {
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="test-title">
      <DialogTitle id="test-title">{`Test of “${name}”`}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          {result.ok
            ? <Alert severity="success">{`The address answered ${result.statusCode} in ${result.durationMs} ms.`}</Alert>
            : <Alert severity="error">{result.error}</Alert>}
          {result.response && <CodeBlock label="What it answered" text={result.response} />}
        </Stack>
      </DialogContent>
      <DialogActions><Button variant="contained" color="inherit" onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}

/** Makes a webhook or changes it. `onDone` gets the signing secret of a new one, or null after a change. */
export function WebhookForm({ hook, onClose, onDone }: Readonly<{ hook: PortalRecord | null; onClose: () => void; onDone: (secret: string | null) => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState<WebhookDraft>(() => ({ name: str(hook?.values.name), url: str(hook?.values.url), events: list(hook?.values.events) }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={hook ? `Edit “${str(hook.values.name)}”` : 'New webhook'}
      submitLabel={hook ? 'Save' : 'Create webhook'}
      busyLabel={hook ? 'Saving…' : 'Creating…'}
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(webhookSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        if (hook) {
          await changeWebhook(org.slug, hook.id, { ...checked.value, version: hook.version });
          onDone(null);
        } else onDone((await createWebhook(org.slug, checked.value)).secret);
      }}
    >
      <TextField label="Name" required autoFocus size="small" fullWidth value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} error={Boolean(errors.name)} helperText={errors.name ?? 'What it is for, such as the order sync.'} />
      <TextField label="Address" required type="url" size="small" fullWidth value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} error={Boolean(errors.url)} helperText={errors.url ?? 'A public https address of your app.'} />
      <WithCatalogue>{(c) => <EventPicker portals={c.events} picked={draft.events} onChange={(events) => setDraft({ ...draft, events })} error={errors.events} />}</WithCatalogue>
    </FormDialog>
  );
}
