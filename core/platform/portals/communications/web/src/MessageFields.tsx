/**
 * The fields of one message, shared by New message and Campaigns: how it is sent, where its text comes from (typed,
 * one of the organization's templates, or one the WhatsApp provider approved), the values it needs and its files.
 */
import { FieldInput, HtmlPreview, useApi, usePortal, type Field, type FileValue } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import FormHelperText from '@mui/material/FormHelperText';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { categoryLabel } from './common.tsx';
import { cataloguePath, composePath, type Catalogue, type Channel, type ChatLook, type ComposeBody, type ComposeOptions, type EmailLook, type ProviderTemplate, type TemplateOffer } from './deskApi.ts';
import { WhatsappBubble } from './WhatsappBubble.tsx';

const CHANNELS: Array<[Channel, string]> = [['email', 'Email'], ['whatsapp', 'WhatsApp'], ['sms', 'SMS']];
const CATEGORIES = ['transactional', 'service', 'notification', 'support', 'billing', 'legal', 'marketing', 'internal'];
/** Where the text comes from: typed here, `own:<id>` (our template) or `approved:<id>` (the provider's). */
export const TYPED = 'typed';

const TEXTS = { to: '', category: 'transactional', subject: '', body: '', fragment: '', cc: '', bcc: '', replyTo: '', mediaUrl: '', sendAt: '' };
export type Texts = typeof TEXTS;
/** A message while someone writes it. */
export type Draft = { channel: Channel; start: string; texts: Texts; vars: Record<string, string>; files: FileValue[] };
export const emptyDraft = (texts: Partial<Texts> = {}): Draft => ({ channel: 'email', start: TYPED, texts: { ...TEXTS, ...texts }, vars: {}, files: [] });

/** A saved message as the form writes it. */
export function draftOf(b: ComposeBody): Draft {
  const start = b.approved ? `approved:${b.approved}` : b.template ? `own:${b.template}` : TYPED;
  const texts = Object.fromEntries(Object.keys(TEXTS).map((k) => [k, b[k as keyof Texts] ?? ''])) as Texts;
  return { channel: b.channel, start, texts, vars: b.vars ?? {}, files: b.files ?? [] };
}

/** What a message can start from on this channel, and the template that is chosen. */
export function useSources(org: string, draft: Draft) {
  const options = useApi<ComposeOptions>(composePath(org));
  const catalogue = useApi<Catalogue>(draft.channel === 'whatsapp' ? cataloguePath(org, 'approved', '') : null);
  const own = (options.data?.templates ?? []).filter((t) => t.channel === draft.channel);
  const approved = draft.channel === 'whatsapp' ? (catalogue.data?.items ?? []) : [];
  return {
    error: options.error ?? catalogue.error,
    retry: options.error ? options.reload : catalogue.reload,
    ready: Boolean(options.data) && (draft.channel !== 'whatsapp' || Boolean(catalogue.data)),
    own,
    approved,
    ownPicked: own.find((t) => draft.start === `own:${t.id}`),
    approvedPicked: approved.find((t) => draft.start === `approved:${t.id}`),
    fragments: options.data?.fragments ?? [],
  };
}
type Picked = Readonly<{ ownPicked?: TemplateOffer; approvedPicked?: ProviderTemplate }>;

const needsMedia = (draft: Draft, { ownPicked, approvedPicked }: Picked) =>
  draft.channel === 'whatsapp' && ['image', 'video', 'document'].includes((ownPicked ?? approvedPicked)?.header ?? '');

/** The message as the server takes it. */
export function bodyOf(draft: Draft, picked: Picked): ComposeBody {
  const { channel, texts, vars, files } = draft;
  const { ownPicked, approvedPicked } = picked;
  const typed = !ownPicked && !approvedPicked;
  const email = channel === 'email';
  return {
    channel,
    to: texts.to,
    sendAt: texts.sendAt && new Date(texts.sendAt).toISOString(),
    ...(ownPicked && { template: ownPicked.id }),
    ...(approvedPicked && { approved: approvedPicked.id }),
    ...(typed ? { body: texts.body, category: texts.category } : { vars }),
    ...(typed && email && { subject: texts.subject, fragment: texts.fragment }),
    ...(email && { cc: texts.cc, bcc: texts.bcc, replyTo: texts.replyTo, files }),
    ...(needsMedia(draft, picked) && { mediaUrl: texts.mediaUrl }),
  };
}

type Props = Readonly<{
  draft: Draft;
  onChange: (next: Draft) => void;
  sources: ReturnType<typeof useSources>;
  errors: Record<string, string>;
  /** A template or channel was chosen: what was wrong before says nothing now. */
  onPick?: () => void;
  /** Stands under the channel: who gets it. */
  children?: ReactNode;
  /** It goes to people by name, so others can get a copy. */
  copies?: boolean;
  /** What may stand in the texts and values, said under them. */
  hint?: string;
}>;

export function MessageFields({ draft, onChange, sources, errors, onPick, children, copies, hint = '' }: Props) {
  const { definition } = usePortal();
  const { channel, start, texts, vars, files } = draft;
  const { own, approved, ownPicked, approvedPicked } = sources;
  const picked = ownPicked ?? approvedPicked;
  const typed = !picked;
  const email = channel === 'email';
  const variables = ownPicked?.variables ?? (approvedPicked?.variables ?? []).map((key) => ({ key, sample: '', description: '' }));
  const gone = !picked && start !== TYPED;
  const goneText = start.startsWith('approved:') ? 'That template is not approved any more. Choose another.' : 'That template is not in use any more. Choose another.';

  const pick = (next: Partial<Draft>) => {
    onPick?.();
    onChange({ ...draft, vars: {}, ...next });
  };
  const set = (key: keyof Texts) => (e: { target: { value: string } }) => onChange({ ...draft, texts: { ...texts, [key]: e.target.value } });
  const field = (key: keyof Texts, label: string, help = '', more: object = {}) => (
    <TextField size="small" fullWidth label={label} value={texts[key]} onChange={set(key)} error={!!errors[key]} helperText={errors[key] ?? help} {...more} />
  );
  const filesField = definition.modules.find((m) => m.id === 'messages')!.fields.find((f) => f.key === 'files')! as Field;
  const textHelp = [email && 'Plain lines become paragraphs; HTML stays as it is.', hint].filter(Boolean).join(' ');

  return (
    <>
      <ToggleButtonGroup size="small" exclusive value={channel} onChange={(_, v: Channel | null) => v && pick({ channel: v, start: TYPED })} aria-label="Send by">
        {CHANNELS.map(([id, label]) => <ToggleButton key={id} value={id}>{label}</ToggleButton>)}
      </ToggleButtonGroup>
      {children}
      <TextField
        select size="small" label="Start from" value={picked ? start : TYPED} onChange={(e) => pick({ start: e.target.value })}
        error={Boolean(errors.template ?? errors.approved)} helperText={errors.template ?? errors.approved ?? (gone ? goneText : '')}
      >
        <MenuItem value={TYPED}>A text typed here</MenuItem>
        {approved.map((t) => <MenuItem key={t.id} value={`approved:${t.id}`}>{t.name} ({t.language}, approved)</MenuItem>)}
        {own.map((t) => <MenuItem key={t.id} value={`own:${t.id}`}>{t.name}</MenuItem>)}
      </TextField>
      {typed && (
        <>
          {email && field('subject', 'Subject')}
          {field('body', 'Text', textHelp, { multiline: true, minRows: 5, maxRows: 16 })}
          <TextField select size="small" label="Kind of message" value={texts.category} onChange={set('category')} error={!!errors.category} helperText={errors.category ?? 'People who switched this kind off do not get it.'}>
            {CATEGORIES.map((c) => <MenuItem key={c} value={c}>{categoryLabel(c)}</MenuItem>)}
          </TextField>
          {email && (
            <TextField select size="small" label="Header and footer" value={texts.fragment} onChange={set('fragment')} error={!!errors.fragment} helperText={errors.fragment}>
              <MenuItem value="">None</MenuItem>
              {sources.fragments.map((f) => <MenuItem key={f.id} value={f.id}>{f.name}</MenuItem>)}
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
              onChange={(e) => onChange({ ...draft, vars: { ...vars, [v.key]: e.target.value } })}
            />
          ))}
          {hint && <FormHelperText>{hint} A value left empty takes the column with its name.</FormHelperText>}
        </Stack>
      )}
      {/* Wrong text or values of a template have no field of their own. */}
      {!typed && (errors.vars ?? errors.body) && <FormHelperText error>{errors.vars ?? errors.body}</FormHelperText>}
      {needsMedia(draft, sources) && field('mediaUrl', `Address of the ${picked!.header}`, 'A public address that starts with https://')}
      {email && (
        <>
          {copies && field('cc', 'Copy to (optional)', 'Only for an email to one person.')}
          {copies && field('bcc', 'Hidden copy to (optional)')}
          {field('replyTo', 'Answers go to (optional)', 'Leave it empty to use the address it is sent from.')}
          <FieldInput field={filesField} value={files} onChange={(v) => onChange({ ...draft, files: v as FileValue[] })} error={errors.files} module="messages" />
        </>
      )}
    </>
  );
}

/** What a person sees of the message. */
export function Preview({ channel, look }: Readonly<{ channel: string; look: EmailLook | ChatLook }>) {
  if (channel === 'email') {
    const { subject, html } = look as EmailLook;
    return (
      <Box>
        <Typography variant="body2" sx={{ fontWeight: 600, mb: 1, overflowWrap: 'anywhere' }}>Subject: {subject}</Typography>
        <HtmlPreview html={html} title="Email preview" height={420} />
      </Box>
    );
  }
  const chat = look as ChatLook;
  return <WhatsappBubble body={chat.text} header={{ kind: chat.header || 'none', text: chat.headerText, url: chat.mediaUrl }} footer={chat.footer} buttons={chat.buttons} />;
}
