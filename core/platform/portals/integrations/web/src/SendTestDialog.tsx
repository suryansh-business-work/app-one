import { errorMessage } from '@dashapp/platform-ui';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Link, Stack, TextField } from '@mui/material';
import { useState, type FormEvent } from 'react';
import { sendTest, type Result, type SendInput } from './api.ts';
import type { Connection, Provider } from './types.ts';

type Props = Readonly<{ org: string; connection: Connection; provider: Provider; onClose: () => void; onSent: () => void }>;

const VERB: Record<string, string> = { voice: 'Call', social: 'Publish', chat: 'Post', ai: 'Ask' };

/** Providers that send one thing only: an OTP widget sends a sign-in code, never typed text. */
const CODE_ONLY = new Set(['msg91-otp']);

/** Sends one real message, call, post or prompt through a connection; it is logged under Deliveries like any other. */
export function SendTestDialog({ org, connection, provider, onClose, onSent }: Props) {
  const [input, setInput] = useState<SendInput>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const set = (key: keyof SendInput) => (event: { target: { value: string } }) => setInput((v) => ({ ...v, [key]: event.target.value }));
  const category = provider.category;
  const codeOnly = CODE_ONLY.has(provider.id);
  const templated = (category === 'whatsapp' || category === 'sms') && !codeOnly;

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const res = await sendTest(org, connection.id, input);
      setResult(res);
      if (res.ok) onSent();
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs" slotProps={{ paper: { component: 'form', onSubmit: submit } as object }}>
      <DialogTitle>
        {category === 'ai' ? 'Try a prompt' : 'Send a test'} · {connection.name}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 0.5 }}>
          {result && (
            <Alert severity={result.ok ? 'success' : 'error'}>
              {result.message}{' '}
              {result.link && (
                <Link href={result.link} target="_blank" rel="noopener noreferrer">
                  Open
                </Link>
              )}
            </Alert>
          )}
          {result?.answer && (
            <Box
              component="pre"
              aria-label="Answer"
              sx={{ m: 0, p: 1.25, borderRadius: 1, bgcolor: 'action.hover', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', typography: 'body2', maxHeight: 280, overflow: 'auto' }}
            >
              {result.answer}
            </Box>
          )}
          {category === 'voice' ? (
            <>
              <TextField label="Your phone (rings first)" value={input.agent ?? ''} onChange={set('agent')} required type="tel" placeholder="+91 98765 43210" />
              <TextField label="Customer phone" value={input.to ?? ''} onChange={set('to')} required type="tel" placeholder="+91 98765 43210" />
            </>
          ) : category === 'ai' ? (
            <TextField label="Prompt" value={input.body ?? ''} onChange={set('body')} multiline minRows={4} required helperText="Sent to the connection's model; the answer shows here." />
          ) : category === 'chat' ? (
            <>
              {provider.id === 'slack' && (
                <TextField label="Channel" value={input.to ?? ''} onChange={set('to')} required placeholder="#alerts" helperText="A channel name or ID the bot has been invited to." />
              )}
              {provider.id === 'telegram' && (
                <TextField label="Chat" value={input.to ?? ''} onChange={set('to')} placeholder="@channel or chat ID" helperText="Leave blank for the connection's default chat." />
              )}
              <TextField label="Message" value={input.body ?? ''} onChange={set('body')} multiline minRows={3} required />
            </>
          ) : codeOnly ? (
            <>
              <TextField label="To (phone)" value={input.to ?? ''} onChange={set('to')} required type="tel" placeholder="+91 98765 43210" />
              <Alert severity="info">The provider makes the code and sends it; nothing is typed here.</Alert>
            </>
          ) : category === 'social' ? (
            <>
              {provider.id === 'youtube' && <TextField label="Video title" value={input.title ?? ''} onChange={set('title')} required />}
              <TextField label={provider.id === 'youtube' ? 'Description' : 'Post text'} value={input.body ?? ''} onChange={set('body')} multiline minRows={3} required={provider.id !== 'youtube'} />
              <TextField
                label={provider.id === 'youtube' ? 'Video URL' : 'Image URL'}
                value={input.mediaUrl ?? ''}
                onChange={set('mediaUrl')}
                type="url"
                required={provider.id === 'instagram' || provider.id === 'youtube'}
                helperText={provider.id === 'instagram' ? 'Instagram posts need a public JPEG.' : 'A public URL the network can download.'}
              />
              {provider.id !== 'youtube' && provider.id !== 'instagram' && <TextField label="Link" value={input.link ?? ''} onChange={set('link')} type="url" />}
            </>
          ) : (
            <>
              <TextField
                label={category === 'email' ? 'To (email)' : 'To (phone)'}
                value={input.to ?? ''}
                onChange={set('to')}
                required
                type={category === 'email' ? 'email' : 'tel'}
                placeholder={category === 'email' ? 'name@example.com' : '+91 98765 43210'}
              />
              {category === 'email' && <TextField label="Subject" value={input.subject ?? ''} onChange={set('subject')} required />}
              {templated && (
                <TextField
                  label="Template"
                  value={input.template ?? ''}
                  onChange={set('template')}
                  helperText="Approved template name, flow or DLT id. Leave blank for a plain text message where the provider allows it."
                />
              )}
              <TextField
                label={input.template ? 'Template variables (one per line)' : 'Message'}
                value={input.body ?? ''}
                onChange={set('body')}
                multiline
                minRows={3}
                required={!input.template}
              />
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Close
        </Button>
        <Button type="submit" variant="contained" disabled={busy}>
          {busy ? 'Sending…' : (VERB[category] ?? 'Send')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
