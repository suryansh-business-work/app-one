/** Making or changing a campaign: what it is, who gets it, the message, and when it goes. */
import {
  check, CodeEditor, HtmlPreview, KeyValues, listQuery, moduleApi, recordApi, RichTextEditor, SectionHeader, useApi, usePortal, withQuery, Wizard, z,
  formatDateTime, type PortalRecord,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import ListItemText from '@mui/material/ListItemText';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import { createRecord, num, str, updateRecord, type Page } from '../api.ts';
import { Loading, localInput, plural, Problem } from '../common.tsx';
import { TemplateField } from '../WhatsApp.tsx';
import { peoplePath, saveHand, sends, type AudienceCheck, type Hand } from './api.ts';

/** The contact's values a message can use, as `{{field|text when empty}}`. */
export const FIELDS: ReadonlyArray<[string, string]> = [
  ['first_name', 'First name'], ['name', 'Full name'], ['last_name', 'Last name'], ['company', 'Company'], ['city', 'City'],
  ['email', 'Email'], ['phone', 'Phone'], ['handle', 'Social handle'], ['organization', 'Your organization'],
];
const FORMATS = [['text', 'Plain text'], ['rich', 'Formatted text'], ['html', 'HTML']] as const;
const NOBODY: Hand = { exclude: [], include: [], leaveOut: [] };

const detailsSchema = z.object({
  name: z.string().trim().min(1, 'Give the campaign a name').max(200, 'Keep the name under 200 characters'),
  goal: z.string().trim().max(500, 'Keep the goal under 500 characters'),
});
const audienceSchema = z.object({ audience: z.string().min(1, 'Pick the audience it goes to') });
const emailSchema = z.object({
  subject: z.string().trim().min(1, 'Write a subject').max(200, 'Keep the subject under 200 characters'),
  preheader: z.string().trim().max(200, 'Keep the preview text under 200 characters'),
  body: z.string().refine((v) => v.replace(/<[^>]*>|&nbsp;|\s/g, '') !== '' || /<img/i.test(v), 'Write the message').max(9000, 'Keep the message under 9,000 characters'),
});
const whatsappSchema = z.object({ template: z.string().trim().min(1, 'Name the approved template').max(200, 'Keep the name under 200 characters') });

export function CampaignWizard({ id, onCancel, onDone }: Readonly<{ id: string; onCancel: () => void; onDone: (id: string) => void }>) {
  const { org } = usePortal();
  const campaign = useApi<PortalRecord>(id ? recordApi(org.slug, 'campaigns', id) : null);
  const people = useApi<AudienceCheck>(id ? peoplePath(org.slug, id, 'left-out', '', 1) : null);
  const lists = useApi<Page>(withQuery(moduleApi(org.slug, 'audiences'), listQuery({ pageSize: 100, sort: { field: 'name', dir: 'asc' } })));
  const error = campaign.error ?? people.error ?? lists.error;
  if (error) return <Problem error={error} retry={() => { campaign.reload(); people.reload(); lists.reload(); }} />;
  if (!lists.data || (id && (!campaign.data || !people.data))) return <Loading />;
  return <Form campaign={campaign.data} hand={people.data?.hand ?? NOBODY} lists={lists.data.items} onCancel={onCancel} onDone={onDone} />;
}

type FormProps = Readonly<{ campaign: PortalRecord | null; hand: Hand; lists: PortalRecord[]; onCancel: () => void; onDone: (id: string) => void }>;

function Form({ campaign, hand, lists, onCancel, onDone }: FormProps) {
  const { org } = usePortal();
  const v = campaign?.values ?? {};
  const [form, setForm] = useState({
    name: str(v.name), goal: str(v.goal), channel: sends(v.channel) ? str(v.channel) : 'email', audience: str(v.audience), subject: str(v.subject), preheader: str(v.preheader),
    bodyMode: str(v.bodyMode) || 'text', body: str(v.body), template: str(v.template), params: str(v.params), scheduledAt: localInput(str(v.scheduledAt)),
  });
  const [exclude, setExclude] = useState(hand.exclude);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const record = useRef(campaign);
  const email = form.channel === 'email';
  const listName = (x: string) => str(lists.find((l) => l.id === x)?.values.name) || 'A deleted list';

  const passes = (schema: Parameters<typeof check>[0]) => () => {
    const result = check(schema, form);
    setErrors(result.ok ? {} : result.errors);
    return result.ok;
  };
  const line = (k: 'name' | 'goal' | 'subject' | 'preheader', label: string, helper?: string) => (
    <TextField label={label} value={form[k]} onChange={(e) => set({ [k]: e.target.value })} error={Boolean(errors[k])} helperText={errors[k] ?? helper} size="small" fullWidth />
  );

  const save = async () => {
    const values = {
      name: form.name.trim(), goal: form.goal.trim() || null, channel: form.channel, audience: form.audience,
      subject: email ? form.subject.trim() : null, preheader: (email && form.preheader.trim()) || null, bodyMode: email ? form.bodyMode : null,
      body: email ? form.body : null, template: email ? null : form.template.trim(), params: (!email && form.params.trim()) || null,
      scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : null,
    };
    // A second try, after the excluded lists failed to save, changes the campaign the first try made.
    const saved = record.current ? await updateRecord(org.slug, 'campaigns', record.current, values) : await createRecord(org.slug, 'campaigns', { ...values, status: 'planned' });
    record.current = saved;
    const listsChanged = exclude.join() !== hand.exclude.join();
    await (listsChanged && saveHand(org.slug, saved.id, { ...hand, exclude }));
    onDone(saved.id);
  };

  const steps = [
    {
      label: 'Campaign',
      validate: passes(detailsSchema),
      content: (
        <Stack spacing={2}>
          {line('name', 'Name')}
          <TextField select label="Channel" value={form.channel} onChange={(e) => set({ channel: e.target.value })} size="small" fullWidth helperText={email ? undefined : 'WhatsApp lets a business start a chat only with a template it approved.'}>
            <MenuItem value="email">Email</MenuItem>
            <MenuItem value="whatsapp">WhatsApp</MenuItem>
          </TextField>
          {line('goal', 'Goal (optional)', 'What a good result looks like, for the people who read the report.')}
        </Stack>
      ),
    },
    {
      label: 'Audience',
      validate: passes(audienceSchema),
      content: (
        <Stack spacing={2}>
          {lists.length === 0 && <Alert severity="info">There are no audiences yet. Make one under Audiences first.</Alert>}
          <TextField select label="Goes to" value={form.audience} onChange={(e) => set({ audience: e.target.value })} error={Boolean(errors.audience)} helperText={errors.audience ?? 'People without an address, and people who opted out, are left out by themselves.'} size="small" fullWidth>
            {lists.map((l) => <MenuItem key={l.id} value={l.id}>{str(l.values.name)} ({plural(num(l.values.memberCount) ?? 0, 'person', 'people')})</MenuItem>)}
          </TextField>
          <TextField
            select
            label="But not to anyone in (optional)"
            value={exclude}
            onChange={(e) => setExclude(e.target.value as unknown as string[])}
            size="small"
            fullWidth
            slotProps={{ select: { multiple: true, renderValue: (s) => (s as string[]).map(listName).join(', ') } }}
          >
            {lists.filter((l) => l.id !== form.audience).map((l) => (
              <MenuItem key={l.id} value={l.id}><Checkbox size="small" checked={exclude.includes(l.id)} /><ListItemText primary={str(l.values.name)} /></MenuItem>
            ))}
          </TextField>
        </Stack>
      ),
    },
    {
      label: 'Message',
      validate: passes(email ? emailSchema : whatsappSchema),
      content: email ? (
        <Stack spacing={2}>
          {line('subject', 'Subject')}
          {line('preheader', 'Preview text (optional)', 'The grey line after the subject in an inbox.')}
          <TextField select label="Format" value={form.bodyMode} onChange={(e) => set({ bodyMode: e.target.value })} size="small" sx={{ width: 220 }}>
            {FORMATS.map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
          </TextField>
          {form.bodyMode === 'text' && <TextField label="Message" value={form.body} onChange={(e) => set({ body: e.target.value })} error={Boolean(errors.body)} helperText={errors.body} multiline minRows={8} size="small" fullWidth />}
          {form.bodyMode === 'rich' && <RichTextEditor label="Message" value={form.body} onChange={(body) => set({ body })} error={Boolean(errors.body)} helperText={errors.body} minHeight={220} />}
          {form.bodyMode === 'html' && (
            <>
              <CodeEditor label="Message" language="html" value={form.body} onChange={(body) => set({ body })} error={Boolean(errors.body)} helperText={errors.body} />
              <HtmlPreview html={form.body} title="As written" height={320} />
            </>
          )}
          <Personal onPick={(f) => set({ body: form.bodyMode === 'rich' ? form.body.replace(/(<\/p>)?$/, (end) => f + end) : form.body + f })} />
        </Stack>
      ) : (
        <Stack spacing={2}>
          <TemplateField label="Approved template" value={form.template} given={form.params.split('\n').filter((l) => l.trim()).length} onChange={(template) => set({ template })} error={errors.template} helperText="Pick one, or type its name exactly as the WhatsApp provider shows it." />
          <TextField label="Values for the template (optional)" value={form.params} onChange={(e) => set({ params: e.target.value })} helperText="One a line, in the order of the template's placeholders." multiline minRows={4} size="small" fullWidth />
          <Personal onPick={(f) => set({ params: form.params + f })} />
        </Stack>
      ),
    },
    {
      label: 'Time and review',
      content: (
        <Stack spacing={2}>
          <TextField label="Send at (optional)" type="datetime-local" value={form.scheduledAt} onChange={(e) => set({ scheduledAt: e.target.value })} helperText="Leave it empty to send as soon as it is launched." size="small" slotProps={{ inputLabel: { shrink: true } }} />
          <KeyValues
            items={[
              ['Campaign', form.name],
              ['Channel', email ? 'Email' : 'WhatsApp'],
              ['Goes to', listName(form.audience)],
              ['Not to', exclude.map(listName).join(', ') || null],
              [email ? 'Subject' : 'Template', email ? form.subject : form.template],
              ['Goes out', form.scheduledAt ? formatDateTime(new Date(form.scheduledAt).toISOString()) : 'When it is launched'],
            ]}
          />
          <Alert severity="info">Saving sends nothing. On the next page you see who it reaches and how it reads, send a test, and launch it.</Alert>
        </Stack>
      ),
    },
  ];

  return (
    <Stack spacing={2}>
      <SectionHeader title={campaign ? `Edit ${str(v.name)}` : 'New campaign'} />
      <Wizard steps={steps} submitLabel="Save campaign" onSubmit={save} onCancel={onCancel} />
    </Stack>
  );
}

function Personal({ onPick }: Readonly<{ onPick: (field: string) => void }>) {
  return (
    <div>
      <Typography variant="body2" color="text.secondary">Add something personal at the end. Text after | is used when it is empty: {'{{first_name|there}}'}.</Typography>
      {FIELDS.map(([key, label]) => <Button key={key} size="small" onClick={() => onPick(`{{${key}}}`)}>{label}</Button>)}
    </div>
  );
}
