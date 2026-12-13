/**
 * Payments: the Razorpay account clients pay their invoices with in the Client portal, for dashapp's platform admins.
 * Secrets are write-only: the page shows whether each one is set, never its value. Saving seals them on the server and
 * the Client portal learns the new settings from the Tech portal's events.
 */
import { ApiError, Card, formatDateTime, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { paymentsPath, savePayments, type PaymentSettings } from './api.ts';
import { Loading, message, Problem } from './common.tsx';

export function Payments({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  if (!session.user.admin) {
    return (
      <Stack spacing={2}>
        <SectionHeader title={title} />
        <Alert severity="info">Only dashapp platform admins can change how clients pay.</Alert>
      </Stack>
    );
  }
  return <PaymentsForm title={title} org={org.slug} />;
}

type Draft = { keyId: string; keySecret: string; webhookSecret: string; enabled: boolean };

function PaymentsForm({ title, org }: Readonly<{ title: string; org: string }>) {
  const data = useApi<PaymentSettings>(paymentsPath(org));
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const s = data.data!;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="The Razorpay account clients pay their invoices with. Secrets are sealed on the server before they are saved and are never shown again."
      />
      {!s.configured && <Alert severity="warning">PAYMENTS_KEY is not set on the server yet, so keys cannot be stored. The next deploy sets it up.</Alert>}
      <Status s={s} />
      <Form key={`${s.version ?? 'new'}`} org={org} s={s} onSaved={data.reload} />
      <Card title="Razorpay webhook">
        <Stack spacing={1} sx={{ p: 2 }}>
          <Typography variant="body2">In Razorpay → Account &amp; Settings → Webhooks, add this URL with the event <b>payment_link.paid</b> and the same webhook secret as here:</Typography>
          <Typography aria-label="Webhook URL" sx={{ fontFamily: 'monospace', wordBreak: 'break-all', p: 1.5, bgcolor: 'action.hover', borderRadius: 1 }}>{s.webhookUrl}</Typography>
        </Stack>
      </Card>
    </Stack>
  );
}

function Status({ s }: Readonly<{ s: PaymentSettings }>) {
  const ready = s.enabled && s.keyId !== '' && s.keySecretSet;
  return (
    <Card title="Status">
      <Stack spacing={1} sx={{ p: 2 }}>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          <Chip size="small" color={ready ? 'success' : 'default'} label={ready ? 'Clients can pay online' : 'Online payment is off'} />
          {s.keyId && <Chip size="small" color={s.mode === 'live' ? 'primary' : 'warning'} label={s.mode === 'live' ? 'Live mode' : 'Test mode'} />}
          <Chip size="small" variant="outlined" label={s.keySecretSet ? `Key secret set${s.keySecretHint ? ` (${s.keySecretHint})` : ''}` : 'No key secret'} />
          <Chip size="small" variant="outlined" label={s.webhookSecretSet ? 'Webhook secret set' : 'No webhook secret'} />
        </Stack>
        {s.updatedAt && <Typography variant="caption" color="text.secondary">Last changed {formatDateTime(s.updatedAt)}{s.updatedBy ? ` by ${s.updatedBy}` : ''}.</Typography>}
      </Stack>
    </Card>
  );
}

function Form({ org, s, onSaved }: Readonly<{ org: string; s: PaymentSettings; onSaved: () => void }>) {
  const [draft, setDraft] = useState<Draft>({ keyId: s.keyId, keySecret: '', webhookSecret: '', enabled: s.version === null ? true : s.enabled });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const disabled = !s.configured || busy;
  const save = async () => {
    setErrors({});
    setNotice(null);
    setBusy(true);
    try {
      await savePayments(org, {
        keyId: draft.keyId.trim(),
        enabled: draft.enabled,
        ...(draft.keySecret.trim() ? { keySecret: draft.keySecret.trim() } : {}),
        ...(draft.webhookSecret.trim() ? { webhookSecret: draft.webhookSecret.trim() } : {}),
      });
      setNotice({ tone: 'success', text: 'Saved. Clients see the change within a minute.' });
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length > 0) setErrors(e.fields);
      setNotice({ tone: 'error', text: message(e) });
    } finally {
      setBusy(false);
    }
  };
  const field = (key: 'keyId' | 'keySecret' | 'webhookSecret', label: string, help: string, secret: boolean) => (
    <TextField
      label={label}
      value={draft[key]}
      onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))}
      error={Boolean(errors[key])}
      helperText={errors[key] ?? help}
      type={secret ? 'password' : 'text'}
      autoComplete="off"
      disabled={disabled}
      size="small"
      fullWidth
    />
  );
  return (
    <Card title="Razorpay account">
      <Stack spacing={1.5} sx={{ p: 2, maxWidth: 560 }}>
        {field('keyId', 'Key Id', 'Razorpay → Account & Settings → API Keys. rzp_test_… for test mode, rzp_live_… to take real money.', false)}
        {field('keySecret', 'Key Secret', s.keySecretSet ? 'Set. Leave empty to keep it.' : 'Shown once when the key is generated.', true)}
        {field('webhookSecret', 'Webhook secret', s.webhookSecretSet ? 'Set. Leave empty to keep it.' : 'The secret you choose when adding the webhook below.', true)}
        <FormControlLabel control={<Switch checked={draft.enabled} disabled={disabled} onChange={(_, v) => setDraft((d) => ({ ...d, enabled: v }))} />} label="Clients can pay online" />
        {notice && <Alert severity={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Alert>}
        <Box>
          <Button variant="contained" disabled={disabled} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
        </Box>
      </Stack>
    </Card>
  );
}
