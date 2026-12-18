import { errorMessage, formatMoney } from '@dashapp/platform-ui';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Link, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useState, type FormEvent } from 'react';
import { codeStep, preflight, sendTest, type CodeChannel, type Preflight, type Result, type SendInput } from './api.ts';
import { Checks } from './LogDialogs.tsx';
import type { Connection, Provider } from './types.ts';

type Props = Readonly<{ org: string; connection: Connection; provider: Provider; onClose: () => void; onSent: () => void }>;

const VERB: Record<string, string> = { voice: 'Call', social: 'Publish', chat: 'Post', ai: 'Ask' };

/** Providers that send one thing only: an OTP widget sends a sign-in code, never typed text. */
const CODE_ONLY = new Set(['msg91-otp']);

/** How a sign-in code can be sent again; the empty one is what the widget is set to. */
const CODE_CHANNELS: [CodeChannel, string][] = [
  ['', 'As the widget is set'],
  ['sms', 'SMS'],
  ['voice', 'Call'],
  ['whatsapp', 'WhatsApp'],
  ['email', 'Email'],
];

/** Sends one real message, call, post or prompt through a connection; it is logged under Deliveries like any other. */
export function SendTestDialog({ org, connection, provider, onClose, onSent }: Props) {
  const [input, setInput] = useState<SendInput>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  // A sign-in code that went out: what the provider calls it, and the next step with it.
  const [sent, setSent] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [channel, setChannel] = useState<CodeChannel>('');
  const [checked, setChecked] = useState<Preflight | null>(null);
  const set = (key: keyof SendInput) => (event: { target: { value: string } }) => {
    setInput((v) => ({ ...v, [key]: event.target.value }));
    setChecked(null);
  };
  const category = provider.category;
  const codeOnly = CODE_ONLY.has(provider.id);
  const browser = provider.id === 'web-push';
  const templated = (category === 'whatsapp' || category === 'sms') && !codeOnly;

  async function run(step: () => Promise<Result>) {
    setBusy(true);
    setResult(null);
    try {
      setResult(await step());
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const send = () =>
    run(async () => {
      const res = await sendTest(org, connection.id, input);
      if (res.ok) {
        onSent();
        if (codeOnly && res.reference) setSent(res.reference);
      }
      return res;
    });
  const step = (what: 'resend' | 'check') => run(() => codeStep(org, connection.id, { step: what, reference: sent!, code: code.trim(), channel }));

  /** Looks at a WhatsApp message before it costs anything. */
  async function check() {
    setBusy(true);
    setResult(null);
    try {
      setChecked(await preflight(org, connection.id, input));
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void (sent ? step('check') : send());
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
          {sent ? (
            <>
              <TextField label="Code they received" value={code} onChange={(e) => setCode(e.target.value)} required slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'one-time-code', maxLength: 10 } }} />
              <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
                <TextField select size="small" label="Send again by" value={channel} onChange={(e) => setChannel(e.target.value as CodeChannel)} sx={{ flexGrow: 1 }}>
                  {CODE_CHANNELS.map(([id, label]) => (
                    <MenuItem key={id} value={id}>
                      {label}
                    </MenuItem>
                  ))}
                </TextField>
                <Button onClick={() => void step('resend')} disabled={busy}>
                  Send again
                </Button>
              </Stack>
            </>
          ) : category === 'voice' ? (
            <>
              <TextField label="Your phone (rings first)" value={input.agent ?? ''} onChange={set('agent')} required type="tel" placeholder="+91 98765 43210" />
              <TextField label="Customer phone" value={input.to ?? ''} onChange={set('to')} required type="tel" placeholder="+91 98765 43210" />
            </>
          ) : category === 'ai' ? (
            <TextField label="Prompt" value={input.body ?? ''} onChange={set('body')} multiline minRows={4} required helperText="Sent to the connection's model; the answer shows here." />
          ) : category === 'push' ? (
            <>
              <TextField
                label={browser ? 'Browser subscription' : 'Device token'}
                value={input.to ?? ''}
                onChange={set('to')}
                required
                multiline={browser}
                minRows={browser ? 3 : undefined}
                helperText={browser ? 'The JSON your site gets from pushManager.subscribe().' : 'The token your app gets from Firebase on one phone or browser.'}
              />
              {browser ? (
                <Alert severity="info">A browser gets a push without content; your service worker then fetches what to show.</Alert>
              ) : (
                <>
                  <TextField label="Title" value={input.title ?? ''} onChange={set('title')} placeholder="Test" />
                  <TextField label="Message" value={input.body ?? ''} onChange={set('body')} required />
                </>
              )}
            </>
          ) : category === 'chat' ? (
            <>
              {provider.id === 'slack' && (
                <TextField label="Channel" value={input.to ?? ''} onChange={set('to')} required placeholder="#alerts" helperText="A channel name or ID the bot has been invited to." />
              )}
              {provider.id === 'telegram' && (
                <TextField label="Chat" value={input.to ?? ''} onChange={set('to')} placeholder="@channel or chat ID" helperText="Leave blank for the connection's default chat." />
              )}
              <TextField label="Title" value={input.title ?? ''} onChange={set('title')} placeholder="Payment failed" />
              <TextField label="Message" value={input.body ?? ''} onChange={set('body')} multiline minRows={3} required />
              <TextField label="Link" value={input.link ?? ''} onChange={set('link')} type="url" helperText={provider.id === 'slack' ? 'Shown as an Open button under the message.' : 'Added under the message.'} />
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
              {category === 'whatsapp' && input.template && (
                <>
                  <TextField label="Template language" value={input.language ?? ''} onChange={set('language')} placeholder="en" helperText="Leave blank for the template language of the connection." />
                  <TextField label="Header image, video or document URL" value={input.mediaUrl ?? ''} onChange={set('mediaUrl')} type="url" helperText="Only for templates with a media header: a public https address." />
                </>
              )}
            </>
          )}
          {checked && (
            <Box component="section" aria-label="Checked">
              <Checks checks={checked.checks} />
              {checked.cost && (
                <Typography variant="body2">
                  It costs {formatMoney(checked.cost.total, checked.cost.currency)} ({checked.cost.rate}).
                </Typography>
              )}
            </Box>
          )}
          {category !== 'ai' && !sent && (
            <Typography variant="caption" color="text.secondary">
              This really goes out, and your provider may charge for it.
            </Typography>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          Close
        </Button>
        {category === 'whatsapp' && (
          <Button onClick={() => void check()} disabled={busy || !input.to}>
            Check first
          </Button>
        )}
        <Button type="submit" variant="contained" disabled={busy}>
          {sent ? (busy ? 'Checking…' : 'Check code') : busy ? 'Sending…' : (VERB[category] ?? 'Send')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
