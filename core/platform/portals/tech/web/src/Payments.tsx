/**
 * Payments: the Razorpay account clients pay their invoices with in the Client portal, for dashapp's platform admins.
 * Secrets are write-only: the page shows whether each one is set, never its value. Saving seals them on the server and
 * the Client portal learns the new settings from the Tech portal's events.
 */
import { Card, Form, formatDateTime, FormPassword, FormSubmit, FormSwitch, FormText, notifySuccess, SectionHeader, useApi, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { paymentsPath, savePayments, type PaymentSettings } from './api.ts';
import { Loading, Problem } from './common.tsx';
import { paymentsSchema } from './schemas.ts';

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
      <AccountForm key={`${s.version ?? 'new'}`} org={org} s={s} onSaved={data.reload} />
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

function AccountForm({ org, s, onSaved }: Readonly<{ org: string; s: PaymentSettings; onSaved: () => void }>) {
  const form = useSchemaForm(paymentsSchema(s), {
    defaultValues: { keyId: s.keyId, keySecret: '', webhookSecret: '', enabled: s.version === null || s.enabled },
    onSubmit: async ({ keySecret, webhookSecret, ...account }) => {
      await savePayments(org, { ...account, ...(keySecret && { keySecret }), ...(webhookSecret && { webhookSecret }) });
      notifySuccess('Saved. Clients see the change within a minute.');
      onSaved();
    },
  });
  const disabled = !s.configured;
  return (
    <Card title="Razorpay account">
      <Form form={form} spacing={1.5} sx={{ p: 2, maxWidth: 560 }}>
        <FormText name="keyId" label="Key Id" hint="Razorpay → Account & Settings → API Keys. rzp_test_… for test mode, rzp_live_… to take real money." autoComplete="off" disabled={disabled} />
        <FormPassword name="keySecret" label="Key Secret" hint={s.keySecretSet ? 'Set. Leave empty to keep it.' : 'Shown once when the key is generated.'} autoComplete="off" disabled={disabled} />
        <FormPassword name="webhookSecret" label="Webhook secret" hint={s.webhookSecretSet ? 'Set. Leave empty to keep it.' : 'The secret you choose when adding the webhook below.'} autoComplete="off" disabled={disabled} />
        <FormSwitch name="enabled" label="Clients can pay online" disabled={disabled} />
        <Box><FormSubmit disabled={disabled} /></Box>
      </Form>
    </Card>
  );
}
