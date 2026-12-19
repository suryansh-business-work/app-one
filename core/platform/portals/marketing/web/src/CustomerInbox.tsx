/** The customer inbox: notifications for customers' notification centre, sending one, and connecting an app. */
import { canManage, Card, CodeBlock, errorMessage, FormDialog, ModuleSection, notifyError, notifySuccess, SectionHeader, Stat, useApi, useConfirm, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { addresses } from './campaigns/api.ts';
import { plural, Problem, useModule } from './common.tsx';
import { actionId, appKeyPath, newAppKey, sendNotification, summaryPath, type EngagementSummary } from './engagementApi.ts';

const share = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)}% of them` : 'Nothing sent yet');

export function CustomerInbox({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const module = useModule('customer-notifications');
  const summary = useApi<EngagementSummary>(summaryPath(org.slug));
  const [sending, setSending] = useState(false);
  const [reload, setReload] = useState(0);
  const s = summary.data;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="What customers find in their notification centre, in your app or on your site."
        actions={<Button variant="contained" onClick={() => setSending(true)}>Send a notification</Button>}
      />
      {summary.error && <Problem error={summary.error} retry={summary.reload} />}
      {s && (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' } }}>
          <Stat label="Sent" value={s.sent} hint="In the last 30 days" />
          <Stat label="Read" value={s.read} hint={share(s.read, s.sent)} />
          <Stat label="Answered" value={s.acted} hint="Pressed one of the buttons" />
        </Box>
      )}
      <ModuleSection key={reload} module={module} title="All notifications" />
      {canManage(session, org) && <AppKey />}
      {sending && (
        <SendDialog
          onClose={() => setSending(false)}
          onDone={() => {
            setSending(false);
            summary.reload();
            setReload((n) => n + 1);
          }}
        />
      )}
    </Stack>
  );
}

function SendDialog({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [form, setForm] = useState({ to: '', title: '', body: '', link: '', actions: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const field = (k: keyof typeof form, label: string, helper?: string, rows?: number) => (
    <TextField label={label} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} error={Boolean(errors[k])} helperText={errors[k] ?? helper} multiline={Boolean(rows)} minRows={rows} size="small" fullWidth />
  );
  return (
    <FormDialog
      title="Send a notification"
      description="For a whole audience, schedule a push notification under “Push and pop-ups” instead."
      submitLabel="Send"
      busyLabel="Sending…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        const labels = form.actions.split('\n').map((x) => x.trim()).filter(Boolean);
        const { sent, leftOut } = await sendNotification(org.slug, {
          to: addresses(form.to), title: form.title, body: form.body, link: form.link, actions: labels.map((label) => ({ id: actionId(label), label })),
        });
        notifySuccess(`Sent to ${plural(sent.length, 'person', 'people')}.${leftOut.length > 0 ? ` Left out, because they turned notifications off: ${leftOut.join(', ')}.` : ''}`);
        onDone();
      }}
    >
      {field('to', 'Customers (email addresses)', 'One a line, at most 100.', 2)}
      {field('title', 'Title')}
      {field('body', 'Message (optional)', undefined, 3)}
      {field('link', 'Opens (optional)', 'A full https:// link or a path in the app, like /offers.')}
      {field('actions', 'Buttons (optional)', 'One a line, at most 3, for example “Yes” and “No”. You see here which one was pressed.', 2)}
    </FormDialog>
  );
}

/** The key an app's server signs a customer's address with, so nobody reads another person's notifications. */
function AppKey() {
  const { org } = usePortal();
  const confirm = useConfirm();
  const [shown, setShown] = useState(false);
  const key = useApi<{ key: string }>(shown ? appKeyPath(org.slug) : null);
  const base = `${window.location.origin}/api/p/${org.slug}`;

  const renew = async () => {
    if (!(await confirm({ title: 'Make a new key?', message: 'Apps that use the current key stop showing notifications until they have the new one.', confirmLabel: 'Make a new key', destructive: true }))) return;
    try {
      await newAppKey(org.slug);
      notifySuccess('New key made. Put it in your apps’ server.');
      key.reload();
    } catch (e) {
      notifyError(errorMessage(e));
    }
  };

  return (
    <Card title="Connect your app or site">
      <Stack spacing={1}>
        <Typography variant="body2">Your server signs the customer’s email address with the key: HMAC-SHA256 of “person:” and the address in lower case, as hex. Keep the key on the server, never in the app.</Typography>
        <CodeBlock
          label="Addresses"
          text={[
            `GET  ${base}/inbox?email=…&signature=…`,
            `POST ${base}/inbox/read        {"email", "signature", "ids"}`,
            `POST ${base}/inbox/{id}/act    {"email", "signature", "action"}`,
            `POST ${base}/devices           {"platform", "token", "email", "signature"}`,
            `POST ${base}/devices/remove    {"token"}`,
          ].join('\n')}
        />
        {key.error && <Problem error={key.error} retry={key.reload} />}
        {key.data && <CodeBlock label="Key" text={key.data.key} />}
        <Stack direction="row" spacing={1}>
          {!shown && <Button size="small" onClick={() => setShown(true)}>Show the key</Button>}
          {shown && <Button size="small" color="error" onClick={() => void renew()}>Make a new key</Button>}
        </Stack>
      </Stack>
    </Card>
  );
}
