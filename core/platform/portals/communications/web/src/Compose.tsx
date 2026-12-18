/**
 * Writing a message by hand: an email, an SMS or a WhatsApp message, typed or from a template (the organization's own,
 * or one the WhatsApp provider approved), now or at a set time. "Check and preview" asks the server who gets it, what
 * is wrong and what it looks like; only a checked message can be sent.
 */
import {
  ApiError, Card, errorMessage, FieldInput, formatDateTime, formatMoney, HtmlPreview, notifySuccess, SectionHeader, sectionPath, useApi, useConfirm, usePortal,
  type Field, type FileValue,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormHelperText from '@mui/material/FormHelperText';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { categoryLabel, count, Loading, Problem } from './common.tsx';
import { cataloguePath, checkMessage, composePath, sendMessage, type Catalogue, type Channel, type ChatLook, type ComposeBody, type ComposeCheck, type ComposeOptions, type EmailLook } from './deskApi.ts';
import { WhatsappBubble } from './WhatsappBubble.tsx';

const CHANNELS: Array<[Channel, string]> = [['email', 'Email'], ['whatsapp', 'WhatsApp'], ['sms', 'SMS']];
const LOGS: Record<Channel, string> = { email: 'email-logs', whatsapp: 'whatsapp-logs', sms: 'messages' };
const CATEGORIES = ['transactional', 'service', 'notification', 'support', 'billing', 'legal', 'marketing', 'internal'];
/** Where the text comes from: typed here, `own:<id>` (our template) or `approved:<id>` (the provider's). */
const TYPED = 'typed';

const EMPTY = { to: '', category: 'transactional', subject: '', body: '', fragment: '', cc: '', bcc: '', replyTo: '', mediaUrl: '', sendAt: '' };
type Texts = typeof EMPTY;
/** One variable to fill in. */
type Variable = { key: string; sample: string; description: string };

const statusWord: Record<string, string> = { queued: 'on the way', scheduled: 'scheduled', held: 'on hold', skipped: 'skipped', failed: 'failed' };
/** What became of the messages just written ("2 on the way · 1 skipped"). */
export const sentLine = (counts: Record<string, number>) => Object.entries(counts).map(([s, n]) => `${count(n)} ${statusWord[s] ?? s}`).join(' · ');

const people = (n: number) => `${count(n)} ${n === 1 ? 'person' : 'people'}`;

function Result({ result, channel }: Readonly<{ result: ComposeCheck; channel: Channel }>) {
  const left = result.optedOut.length;
  return (
    <Stack spacing={1.5}>
      {!result.ready && <Alert severity="error">Not ready yet. What is wrong is written under the fields.</Alert>}
      {result.ready && (
        <Alert severity={result.reach ? 'success' : 'warning'}>
          {result.reach ? `Ready for ${people(result.reach)}` : 'Nobody would get this'}
          {result.sendAt && `, on ${formatDateTime(result.sendAt)}`}
        </Alert>
      )}
      {result.warnings.map((w) => <Alert key={w} severity="warning">{w}</Alert>)}
      <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
        Sent as {categoryLabel(result.category)}
        {result.cost !== null && ` · Costs about ${formatMoney(result.cost)}`}
        {result.room !== null && ` · ${count(result.room)} more fit in the daily limit`}
        {result.duplicates > 0 && ` · ${count(result.duplicates)} written twice, sent once`}
      </Typography>
      {left > 0 && <Alert severity="info">{people(left)} opted out and will not get it: {result.optedOut.slice(0, 5).join(', ')}{left > 5 && ` and ${count(left - 5)} more`}</Alert>}
      {channel === 'email' ? <EmailPreview look={result.preview as EmailLook} /> : <ChatPreview look={result.preview as ChatLook} />}
    </Stack>
  );
}

const EmailPreview = ({ look }: Readonly<{ look: EmailLook }>) => (
  <Box>
    <Typography variant="body2" sx={{ fontWeight: 600, mb: 1, overflowWrap: 'anywhere' }}>Subject: {look.subject}</Typography>
    <HtmlPreview html={look.html} title="Email preview" height={420} />
  </Box>
);

const ChatPreview = ({ look }: Readonly<{ look: ChatLook }>) => (
  <WhatsappBubble body={look.text} header={{ kind: look.header || 'none', text: look.headerText, url: look.mediaUrl }} footer={look.footer} buttons={look.buttons} />
);

export function Compose({ title }: Readonly<{ title: string }>) {
  const { org, definition } = usePortal();
  const confirm = useConfirm();
  const [params] = useSearchParams();
  const asked = params.get('approved');
  const [channel, setChannel] = useState<Channel>(asked ? 'whatsapp' : 'email');
  const [start, setStart] = useState(asked ? `approved:${asked}` : TYPED);
  const [texts, setTexts] = useState<Texts>(EMPTY);
  const [vars, setVars] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<FileValue[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<ComposeCheck | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const options = useApi<ComposeOptions>(composePath(org.slug));
  const catalogue = useApi<Catalogue>(channel === 'whatsapp' ? cataloguePath(org.slug, 'approved', '') : null);

  const own = (options.data?.templates ?? []).filter((t) => t.channel === channel);
  const approved = channel === 'whatsapp' ? (catalogue.data?.items ?? []) : [];
  const ownPicked = own.find((t) => start === `own:${t.id}`);
  const approvedPicked = approved.find((t) => start === `approved:${t.id}`);
  const picked = ownPicked ?? approvedPicked;
  const typed = !picked;
  const variables: Variable[] = ownPicked?.variables ?? (approvedPicked?.variables ?? []).map((key) => ({ key, sample: '', description: '' }));
  const media = channel === 'whatsapp' && ['image', 'video', 'document'].includes(picked?.header ?? '');
  const email = channel === 'email';

  /** A change makes the last check worthless. */
  const changed = () => {
    setResult(null);
    setProblem(null);
  };
  const set = (key: keyof Texts) => (e: { target: { value: string } }) => {
    changed();
    setTexts((t) => ({ ...t, [key]: e.target.value }));
  };
  const pick = (value: string) => {
    changed();
    setErrors({});
    setVars({});
    setStart(value);
  };
  const toChannel = (next: Channel) => {
    pick(TYPED);
    setChannel(next);
  };

  const body = (): ComposeBody => ({
    channel,
    to: texts.to,
    sendAt: texts.sendAt && new Date(texts.sendAt).toISOString(),
    ...(ownPicked && { template: ownPicked.id }),
    ...(approvedPicked && { approved: approvedPicked.id }),
    ...(typed ? { body: texts.body, category: texts.category } : { vars }),
    ...(typed && email && { subject: texts.subject, fragment: texts.fragment }),
    ...(email && { cc: texts.cc, bcc: texts.bcc, replyTo: texts.replyTo, files }),
    ...(media && { mediaUrl: texts.mediaUrl }),
  });
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(null);
    try {
      await work();
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fields);
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const check = () => run(async () => {
    const r = await checkMessage(org.slug, body());
    setErrors(r.errors);
    setResult(r);
  });
  const send = async (r: ComposeCheck) => {
    const when = r.sendAt ? `It goes out on ${formatDateTime(r.sendAt)}. You can cancel it before that.` : 'It goes out now and cannot be taken back.';
    const sure = await confirm({ title: `Send to ${people(r.reach)}?`, message: when, confirmLabel: r.sendAt ? 'Schedule' : 'Send' });
    if (!sure) return;
    await run(async () => {
      const { counts } = await sendMessage(org.slug, body());
      notifySuccess(`${sentLine(counts)}.`);
      setTexts(EMPTY);
      setFiles([]);
      pick(TYPED);
    });
  };

  const field = (key: keyof Texts, label: string, help = '', more: object = {}) => (
    <TextField size="small" fullWidth label={label} value={texts[key]} onChange={set(key)} error={!!errors[key]} helperText={errors[key] ?? help} {...more} />
  );
  const filesField = definition.modules.find((m) => m.id === 'messages')!.fields.find((f) => f.key === 'files')! as Field;

  const failed = options.error ?? catalogue.error;
  if (failed) return <Problem error={failed} retry={options.error ? options.reload : catalogue.reload} />;
  if (!options.data || (channel === 'whatsapp' && !catalogue.data)) return <Loading />;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="Everyone gets a message of their own, so nobody sees who else got it. Opt-outs and sending rules always hold."
        actions={<Button component={RouterLink} to={sectionPath(org.slug, LOGS[channel])}>See what was sent</Button>}
      />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 2, alignItems: 'start' }}>
        <Card title="Message">
          <Stack spacing={2}>
            <ToggleButtonGroup size="small" exclusive value={channel} onChange={(_, v: Channel | null) => v && toChannel(v)} aria-label="Send by">
              {CHANNELS.map(([id, label]) => <ToggleButton key={id} value={id}>{label}</ToggleButton>)}
            </ToggleButtonGroup>
            {field('to', 'To', email ? 'Addresses, separated by commas or lines; at most 200.' : 'Numbers with their country code, separated by commas or lines; at most 200.', { multiline: true, maxRows: 6 })}
            <TextField
              select size="small" label="Start from" value={picked ? start : TYPED} onChange={(e) => pick(e.target.value)}
              error={Boolean(errors.template ?? errors.approved)} helperText={errors.template ?? errors.approved ?? (asked && typed && channel === 'whatsapp' && start !== TYPED ? 'That template is not approved any more. Choose another.' : '')}
            >
              <MenuItem value={TYPED}>A text typed here</MenuItem>
              {approved.map((t) => <MenuItem key={t.id} value={`approved:${t.id}`}>{t.name} ({t.language}, approved)</MenuItem>)}
              {own.map((t) => <MenuItem key={t.id} value={`own:${t.id}`}>{t.name}</MenuItem>)}
            </TextField>
            {typed && (
              <>
                {email && field('subject', 'Subject')}
                {field('body', 'Text', email ? 'Plain lines become paragraphs; HTML stays as it is.' : '', { multiline: true, minRows: 5, maxRows: 16 })}
                <TextField select size="small" label="Kind of message" value={texts.category} onChange={set('category')} error={!!errors.category} helperText={errors.category ?? 'People who switched this kind off do not get it.'}>
                  {CATEGORIES.map((c) => <MenuItem key={c} value={c}>{categoryLabel(c)}</MenuItem>)}
                </TextField>
                {email && (
                  <TextField select size="small" label="Header and footer" value={texts.fragment} onChange={set('fragment')} error={!!errors.fragment} helperText={errors.fragment}>
                    <MenuItem value="">None</MenuItem>
                    {options.data.fragments.map((f) => <MenuItem key={f.id} value={f.id}>{f.name}</MenuItem>)}
                  </TextField>
                )}
              </>
            )}
            {variables.length > 0 && (
              <Stack spacing={1.5} role="group" aria-label="Values">
                {variables.map((v) => (
                  <TextField
                    key={v.key} size="small" label={`Value of ${v.key}`} value={vars[v.key] ?? ''} error={!!errors.vars && !vars[v.key]?.trim()}
                    helperText={v.description || (v.sample && `For example ${v.sample}`)}
                    onChange={(e) => { changed(); setVars((all) => ({ ...all, [v.key]: e.target.value })); }}
                  />
                ))}
              </Stack>
            )}
            {/* Wrong text or values of a template have no field of their own. */}
            {!typed && (errors.vars ?? errors.body) && <FormHelperText error>{errors.vars ?? errors.body}</FormHelperText>}
            {media && field('mediaUrl', `Address of the ${picked!.header}`, 'A public address that starts with https://')}
            {email && (
              <>
                {field('cc', 'Copy to (optional)', 'Only for an email to one person.')}
                {field('bcc', 'Hidden copy to (optional)')}
                {field('replyTo', 'Answers go to (optional)', 'Leave it empty to use the address it is sent from.')}
                <FieldInput field={filesField} value={files} onChange={(v) => { changed(); setFiles(v as FileValue[]); }} error={errors.files} module="messages" />
              </>
            )}
            {field('sendAt', 'Send at (optional)', 'Leave it empty to send now.', { type: 'datetime-local', slotProps: { inputLabel: { shrink: true } } })}
            {problem && <Alert severity="error">{problem}</Alert>}
            <Button variant={result?.ready ? 'outlined' : 'contained'} onClick={() => void check()} disabled={busy} sx={{ alignSelf: 'flex-start' }}>{busy ? 'One moment…' : 'Check and preview'}</Button>
          </Stack>
        </Card>
        <Card title="Preview">
          {result ? (
            <Stack spacing={2}>
              <Result result={result} channel={channel} />
              {result.ready && result.reach > 0 && (
                <Button variant="contained" onClick={() => void send(result)} disabled={busy} sx={{ alignSelf: 'flex-start' }}>
                  {result.sendAt ? 'Schedule for' : 'Send to'} {people(result.reach)}
                </Button>
              )}
            </Stack>
          ) : (
            <Typography variant="body2" color="text.secondary">
              Check the message to see who gets it, what it costs and what it looks like. Templates are under <Link component={RouterLink} to={sectionPath(org.slug, email ? 'email-templates' : 'templates')}>templates</Link>.
            </Typography>
          )}
        </Card>
      </Box>
    </Stack>
  );
}
