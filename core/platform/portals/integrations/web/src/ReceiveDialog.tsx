import { errorMessage, formatDateTime } from '@dashapp/platform-ui';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputAdornment, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { inboundAddress, type InboundAddress } from './api.ts';
import type { Connection } from './types.ts';

/** Where each provider takes the address, and what to choose there. */
const STEPS: Record<string, string[]> = {
  'meta-whatsapp': ['In your Meta app open WhatsApp → Configuration → Webhook and press Edit.', 'Paste the address as Callback URL and the verify token, then press Verify and save.', 'Under Webhook fields subscribe to “messages” (it also carries delivery reports) and “message_template_status_update”.'],
  wati: ['In WATI open Connectors → Webhooks and add a webhook.', 'Paste the address, choose “Message received” and the sent, delivered, read and failed events, and switch it on.'],
  gupshup: ['In Gupshup open your app → Webhooks and add a webhook.', 'Paste the address, choose the v2 payload format, the “Message” events and “Sent, Delivered, Read, Failed”.'],
  interakt: ['In Interakt open Settings → Developer settings → Webhooks.', 'Paste the address and choose “Message received” and the message status events.', 'Copy the secret key shown there into this connection (Edit → Webhook secret).'],
  aisensy: ['In AiSensy open Manage → Webhooks and add an endpoint.', 'Paste the address and choose the topics “message.sender.user” and “message.status.updated”.', 'Copy the secret shown there into this connection (Edit → Webhook secret).'],
  sendgrid: ['In SendGrid open Settings → Mail settings → Event webhooks and create one.', 'Paste the address and choose processed, delivered, opened, bounced and dropped.', 'Switch on Signed event webhook and copy its verification key into this connection (Edit).'],
  resend: ['In Resend open Webhooks and add one.', 'Paste the address and choose email.delivered, email.opened, email.bounced and email.failed.', 'Copy the signing secret into this connection (Edit).'],
  postmark: ['In Postmark open your server → the message stream → Webhooks and add one.', 'Paste the address and choose delivery, bounce and open.'],
  mailgun: ['In Mailgun open Send → Webhooks for your domain.', 'Add the address for delivered, opened and permanent failure.'],
  brevo: ['In Brevo open Transactional → Settings → Webhook and add one.', 'Paste the address and choose delivered, opened, hard bounce, blocked and invalid email.'],
  postal: ['In Postal open the mail server → Webhooks and add one.', 'Paste the address and choose every event.'],
  msg91: ['In MSG91 open SMS → Webhook and add one.', 'Paste the address and choose the delivery report events.'],
  razorpay: ['In Razorpay open Account & settings → Webhooks and add one.', 'Paste the address and enter the same webhook secret there and in this connection (Edit).', 'Choose the payment events authorized, captured and failed, the refund events created, processed and failed, and settlement.processed.'],
  razorpayx: ['In RazorpayX open Settings → Developer controls → Webhooks and add one.', 'Paste the address and enter the same webhook secret there and in this connection (Edit).', 'Choose every payout event, and fund_account.validation.completed and failed.'],
  stripe: ['In Stripe open Developers → Webhooks and add an endpoint with this address.', 'Choose payment_intent.succeeded, amount_capturable_updated, payment_failed and canceled, the refund events and payout.paid.', 'Copy the signing secret shown there into this connection (Edit → Webhook secret).'],
};
STEPS['msg91-otp'] = STEPS.msg91!;
STEPS.wapi = STEPS['meta-whatsapp']!;

/** What the connection lacks when its provider's posts are not checked yet. */
const KEY: Record<string, string> = {
  'meta-whatsapp': 'app secret',
  wapi: 'app secret',
  vonage: 'signature secret',
  mailgun: 'webhook signing key',
  sendgrid: 'webhook verification key',
  postal: 'webhook public key',
};

/** "messages and delivery reports", or the one of them the provider posts. */
const posted = (a: InboundAddress) => (a.payments ? 'payment news' : [a.messages && 'messages', a.reports && 'delivery reports'].filter(Boolean).join(' and '));

function CopyField({ label, value }: Readonly<{ label: string; value: string }>) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
  };
  return (
    <TextField
      label={label}
      value={value}
      size="small"
      fullWidth
      helperText={copied ? 'Copied.' : ' '}
      slotProps={{
        input: {
          readOnly: true,
          endAdornment: (
            <InputAdornment position="end">
              <Tooltip title="Copy">
                <IconButton size="small" edge="end" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => void copy()}>
                  <ContentCopyIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            </InputAdornment>
          ),
        },
      }}
    />
  );
}

/** The address a provider posts messages and delivery reports to, and where to enter it there. */
export function ReceiveDialog({ org, connection, onClose }: Readonly<{ org: string; connection: Connection; onClose: () => void }>) {
  const [address, setAddress] = useState<InboundAddress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const load = useCallback(
    async (renew: boolean) => {
      try {
        setError(null);
        setAddress(await inboundAddress(org, connection.id, renew));
      } catch (e) {
        setError(errorMessage(e));
      }
    },
    [org, connection.id],
  );
  useEffect(() => void load(false), [load]);
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        {address ? `Receive ${posted(address)}` : 'Receive'} · {connection.name}
      </DialogTitle>
      <DialogContent>
        {error && (
          <Alert severity="error" sx={{ mb: 1.5 }}>
            {error}
          </Alert>
        )}
        {!address && !error && (
          <Box sx={{ display: 'grid', placeItems: 'center', py: 3 }}>
            <CircularProgress size={22} aria-label="Loading" />
          </Box>
        )}
        {address && (
          <Stack spacing={1.5} sx={{ pt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              {address.automatic
                ? 'Nothing to set up: the provider is told this address with every message or call, and reports back whether it arrived.'
                : 'Give your provider this address once.'}
              {address.messages && ' What people write then reaches your portals, such as the WhatsApp agents.'}
              {address.payments && ' Finance then hears of every payment, refund and payout as it happens.'}
              {address.reports && !address.automatic && ' Messages then show whether they were delivered, read or failed, and why.'}
            </Typography>
            <CopyField label="Address" value={address.url} />
            {address.verifyToken && <CopyField label="Verify token" value={address.verifyToken} />}
            {!address.automatic && (
              <Box component="ol" sx={{ m: 0, pl: 2.5, typography: 'body2', '& li + li': { mt: 0.5 } }}>
                {(STEPS[connection.provider] ?? ['Add the address as a webhook in your provider’s settings.']).map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </Box>
            )}
            {address.signed === false && (
              <Alert severity={address.payments ? 'warning' : 'info'}>
                {address.payments
                  ? 'Add the webhook secret to this connection (Edit). Until then every post is refused, because nothing proves that it comes from your gateway.'
                  : `Add the ${KEY[connection.provider] ?? 'webhook secret'} to this connection (Edit), and every post is checked to really come from your provider.`}
              </Alert>
            )}
            <Typography variant="body2">{address.lastAt ? `Last post: ${formatDateTime(address.lastAt)}.` : 'Nothing has arrived yet.'}</Typography>
            {asking ? (
              <Alert
                severity="warning"
                action={
                  <Stack direction="row">
                    <Button size="small" color="inherit" onClick={() => setAsking(false)}>
                      Keep it
                    </Button>
                    <Button
                      size="small"
                      color="inherit"
                      onClick={() => {
                        setAsking(false);
                        void load(true);
                      }}
                    >
                      Make a new one
                    </Button>
                  </Stack>
                }
              >
                The old address stops working at once.
              </Alert>
            ) : (
              <Box>
                <Button size="small" onClick={() => setAsking(true)}>
                  New address
                </Button>
              </Box>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} variant="contained">
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
}
