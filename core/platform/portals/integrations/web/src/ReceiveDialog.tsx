import { errorMessage, formatDateTime } from '@dashapp/platform-ui';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputAdornment, Stack, TextField, Tooltip, Typography } from '@mui/material';
import { useCallback, useEffect, useState } from 'react';
import { inboundAddress, type InboundAddress } from './api.ts';
import type { Connection } from './types.ts';

/** Where each provider takes the address. */
const STEPS: Record<string, string[]> = {
  'meta-whatsapp': ['In your Meta app open WhatsApp → Configuration → Webhook and press Edit.', 'Paste the address as Callback URL and the verify token, then press Verify and save.', 'Under Webhook fields subscribe to “messages”.'],
  wati: ['In WATI open Connectors → Webhooks and add a webhook.', 'Paste the address, choose the event “Message received” and switch it on.'],
  gupshup: ['In Gupshup open your app → Webhooks and add a webhook.', 'Paste the address, choose the v2 payload format and the “Message” events.'],
  interakt: ['In Interakt open Settings → Developer settings → Webhooks.', 'Paste the address and choose “Message received”.'],
  aisensy: ['In AiSensy open Manage → Webhooks and add an endpoint.', 'Paste the address and choose the topic “message.sender.user”.'],
};
STEPS.wapi = STEPS['meta-whatsapp']!;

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

/** The address a WhatsApp provider posts incoming messages to, and where to enter it there. */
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
      <DialogTitle>Receive messages · {connection.name}</DialogTitle>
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
              Give your provider this address once. What people write then reaches your portals, such as the WhatsApp agents.
            </Typography>
            <CopyField label="Address" value={address.url} />
            {address.verifyToken && <CopyField label="Verify token" value={address.verifyToken} />}
            <Box component="ol" sx={{ m: 0, pl: 2.5, typography: 'body2', '& li + li': { mt: 0.5 } }}>
              {(STEPS[connection.provider] ?? []).map((s) => (
                <li key={s}>{s}</li>
              ))}
            </Box>
            {address.signed === false && <Alert severity="info">Add the app secret to this connection (Edit), and every message is checked to really come from Meta.</Alert>}
            <Typography variant="body2">{address.lastAt ? `Last message: ${formatDateTime(address.lastAt)}.` : 'No message has arrived yet.'}</Typography>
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
