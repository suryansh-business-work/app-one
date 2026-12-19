import { errorMessage, formatMoney, FormSelect, FormText, useSchemaForm } from '@dashapp/platform-ui';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import { useState } from 'react';
import { codeStep, preflight, sendTest, type CodeChannel, type Preflight, type Result, type SendInput } from './api.ts';
import { Checks } from './LogDialogs.tsx';
import { codeSchema, isCodeOnly, needsOf, sendSchema } from './schemas.ts';
import { Said, StayDialog } from './StayDialog.tsx';
import type { Connection, Provider } from './types.ts';

type Props = Readonly<{ org: string; connection: Connection; provider: Provider; onClose: () => void; onSent: () => void }>;

const VERB: Record<string, string> = { voice: 'Call', social: 'Publish', chat: 'Post', ai: 'Ask' };
const PHONE = { type: 'tel', placeholder: '+91 98765 43210' };

/** How a sign-in code can be sent again, when not as the widget is set. */
const CODE_CHANNELS: Array<{ value: CodeChannel; label: string }> = [
  { value: 'sms', label: 'SMS' },
  { value: 'voice', label: 'Call' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
];

/** What is written, without the fields left blank. */
const written = (values: Record<string, string>): SendInput => Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim() !== ''));

/** Sends one real message, call, post or prompt through a connection; it is logged under Deliveries like any other. */
export function SendTestDialog(props: Props) {
  // A sign-in code that went out: its next step is to check it.
  const [sent, setSent] = useState<Result | null>(null);
  return sent ? <CodeDialog {...props} sent={sent} /> : <MessageDialog {...props} onCode={setSent} />;
}

function MessageDialog({ org, connection, provider, onClose, onSent, onCode }: Props & Readonly<{ onCode: (sent: Result) => void }>) {
  const { category } = provider;
  const [result, setResult] = useState<Result | null>(null);
  const [checking, setChecking] = useState(false);
  // Only true of what was written then.
  const [checked, setChecked] = useState<{ of: string; answer: Preflight } | null>(null);
  const form = useSchemaForm(sendSchema(provider), {
    defaultValues: { agent: '', to: '', subject: '', title: '', template: '', language: '', body: '', mediaUrl: '', link: '' },
    onSubmit: async (values) => {
      setResult(null);
      const answer = await sendTest(org, connection.id, written(values));
      setResult(answer);
      if (!answer.ok) return;
      onSent();
      if (isCodeOnly(provider) && answer.reference) onCode(answer);
    },
  });
  const now = form.watch();
  const of = JSON.stringify(now);

  /** Looks at a WhatsApp message before it costs anything. */
  async function check() {
    setChecking(true);
    setResult(null);
    try {
      setChecked({ of, answer: await preflight(org, connection.id, written(now)) });
    } catch (err) {
      setResult({ ok: false, message: errorMessage(err) });
    } finally {
      setChecking(false);
    }
  }

  return (
    <StayDialog
      form={form} title={`${category === 'ai' ? 'Try a prompt' : 'Send a test'} · ${connection.name}`} submitLabel={VERB[category] ?? 'Send'} busyLabel="Sending…" busy={checking} onClose={onClose}
      actions={category === 'whatsapp' && <Button onClick={() => void check()} disabled={checking || form.busy || !now.to}>Check first</Button>}
    >
      {result && <Said ok={result.ok} message={result.message} href={result.link} link="Open" />}
      {result?.answer && (
        <Box
          component="pre" aria-label="Answer"
          sx={{ m: 0, p: 1.25, borderRadius: 1, bgcolor: 'action.hover', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', typography: 'body2', maxHeight: 280, overflow: 'auto' }}
        >
          {result.answer}
        </Box>
      )}
      <Fields provider={provider} templated={now.template !== ''} />
      {checked?.of === of && <Checked answer={checked.answer} />}
      {category !== 'ai' && <Typography variant="caption" color="text.secondary">This really goes out, and your provider may charge for it.</Typography>}
    </StayDialog>
  );
}

function Checked({ answer: { checks, cost } }: Readonly<{ answer: Preflight }>) {
  return (
    <Box component="section" aria-label="Checked">
      <Checks checks={checks} />
      {cost && <Typography variant="body2">It costs {formatMoney(cost.total, cost.currency)} ({cost.rate}).</Typography>}
    </Box>
  );
}

/** A sign-in code that went out: is it the one they got, or send it again. */
function CodeDialog({ org, connection, onClose, sent }: Props & Readonly<{ sent: Result }>) {
  const [result, setResult] = useState(sent);
  const [again, setAgain] = useState(false);
  const step = async (what: 'resend' | 'check', { code, channel }: { code: string; channel: string }) => {
    setResult(await codeStep(org, connection.id, { step: what, reference: sent.reference!, code: code.trim(), channel: channel as CodeChannel }));
  };
  const form = useSchemaForm(codeSchema, { defaultValues: { code: '', channel: '' }, onSubmit: (values) => step('check', values) });
  const resend = async () => {
    setAgain(true);
    await step('resend', form.getValues()).catch((err: unknown) => setResult({ ok: false, message: errorMessage(err) }));
    setAgain(false);
  };
  return (
    <StayDialog form={form} title={`Send a test · ${connection.name}`} submitLabel="Check code" busyLabel="Checking…" busy={again} onClose={onClose}>
      <Said ok={result.ok} message={result.message} />
      <FormText name="code" label="Code they received" required slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'one-time-code', maxLength: 10 } }} />
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
        <FormSelect name="channel" label="Send again by" size="small" options={CODE_CHANNELS} none="As the widget is set" />
        <Button onClick={() => void resend()} disabled={again || form.busy} sx={{ flexShrink: 0 }}>Send again</Button>
      </Stack>
    </StayDialog>
  );
}

type FieldsProps = Readonly<{ provider: Provider; templated: boolean }>;

/** The fields a kind of provider takes. */
function Fields(props: FieldsProps) {
  const { category } = props.provider;
  if (category === 'voice') {
    return (
      <>
        <FormText name="agent" label="Your phone (rings first)" required {...PHONE} />
        <FormText name="to" label="Customer phone" required {...PHONE} />
      </>
    );
  }
  if (category === 'ai') return <FormText name="body" label="Prompt" multiline minRows={4} required hint="Sent to the connection's model; the answer shows here." />;
  if (category === 'push') return <PushFields {...props} />;
  if (category === 'chat') return <ChatFields {...props} />;
  if (category === 'social') return <PostFields {...props} />;
  if (isCodeOnly(props.provider)) {
    return (
      <>
        <FormText name="to" label="To (phone)" required {...PHONE} />
        <Alert severity="info">The provider makes the code and sends it; nothing is typed here.</Alert>
      </>
    );
  }
  return <MessageFields {...props} />;
}

function PushFields({ provider }: FieldsProps) {
  if (provider.id === 'web-push') {
    return (
      <>
        <FormText name="to" label="Browser subscription" required multiline minRows={3} hint="The JSON your site gets from pushManager.subscribe()." />
        <Alert severity="info">A browser gets a push without content; your service worker then fetches what to show.</Alert>
      </>
    );
  }
  return (
    <>
      <FormText name="to" label="Device token" required hint="The token your app gets from Firebase on one phone or browser." />
      <FormText name="title" label="Title" placeholder="Test" />
      <FormText name="body" label="Message" required />
    </>
  );
}

function ChatFields({ provider }: FieldsProps) {
  return (
    <>
      {provider.id === 'slack' && <FormText name="to" label="Channel" required placeholder="#alerts" hint="A channel name or ID the bot has been invited to." />}
      {provider.id === 'telegram' && <FormText name="to" label="Chat" placeholder="@channel or chat ID" hint="Leave blank for the connection's default chat." />}
      <FormText name="title" label="Title" placeholder="Payment failed" />
      <FormText name="body" label="Message" multiline minRows={3} required />
      <FormText name="link" label="Link" type="url" hint={provider.id === 'slack' ? 'Shown as an Open button under the message.' : 'Added under the message.'} />
    </>
  );
}

function PostFields({ provider }: FieldsProps) {
  const needs = needsOf(provider);
  const video = needs.title;
  return (
    <>
      {video && <FormText name="title" label="Video title" required />}
      <FormText name="body" label={video ? 'Description' : 'Post text'} multiline minRows={3} required={needs.body} />
      <FormText
        name="mediaUrl" label={video ? 'Video URL' : 'Image URL'} type="url" required={needs.mediaUrl}
        hint={provider.id === 'instagram' ? 'Instagram posts need a public JPEG.' : 'A public URL the network can download.'}
      />
      {!needs.mediaUrl && <FormText name="link" label="Link" type="url" />}
    </>
  );
}

function MessageFields({ provider: { category }, templated }: FieldsProps) {
  const email = category === 'email';
  return (
    <>
      <FormText name="to" required {...(email ? { label: 'To (email)', type: 'email', placeholder: 'name@example.com' } : { label: 'To (phone)', ...PHONE })} />
      {email && <FormText name="subject" label="Subject" required />}
      {(category === 'whatsapp' || category === 'sms') && <FormText name="template" label="Template" hint="Approved template name, flow or DLT id. Leave blank for a plain text message where the provider allows it." />}
      <FormText name="body" label={templated ? 'Template variables (one per line)' : 'Message'} multiline minRows={3} required={!templated} />
      {category === 'whatsapp' && templated && (
        <>
          <FormText name="language" label="Template language" placeholder="en" hint="Leave blank for the template language of the connection." />
          <FormText name="mediaUrl" label="Header image, video or document URL" type="url" hint="Only for templates with a media header: a public https address." />
        </>
      )}
    </>
  );
}
