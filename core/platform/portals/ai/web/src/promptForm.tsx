/** Writing a prompt: its placeholders and length while typing, and what an AI feature needs to stay in it. */
import { check, FormDialog, StatusChip, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { saveRecord, str } from './api.ts';
import { count, useCategories, useIsAdmin } from './common.tsx';
import { newPromptSchema, promptSchema, type PromptForm } from './schemas.ts';

/** The placeholder names in a prompt, each once, as the server reads them: letters, digits and underscores. */
export const placeholdersOf = (text: string): string[] => [...new Set([...text.matchAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g)].map((m) => m[1]!))];
/** About four characters a token. */
export const tokensOf = (text: string): number => Math.ceil([...text.trim()].length / 4);

const tagsOf = (s: string) => s.split(',').map((t) => t.trim()).filter(Boolean);
const formOf = (p: PortalRecord | null, category: string): PromptForm => {
  const v = p?.values ?? {};
  return {
    title: str(v.title), kind: v.kind === 'feature' ? 'feature' : 'library', key: str(v.key), role: v.role === 'user' ? 'user' : 'system',
    category: str(v.category) || category, description: str(v.description), model: str(v.model), status: v.status === 'approved' ? 'approved' : 'draft',
    tags: Array.isArray(v.tags) ? v.tags.join(', ') : '', prompt: str(v.prompt),
  };
};

/** Live notes under the text: its placeholders, its length, and what is missing. */
function TextNotes({ text, required }: Readonly<{ text: string; required: readonly string[] }>) {
  const has = placeholdersOf(text);
  const lost = required.filter((name) => !has.includes(name));
  return (
    <Stack spacing={1}>
      <Stack direction="row" sx={{ gap: 0.75, flexWrap: 'wrap', alignItems: 'center' }}>
        <Typography variant="caption" color="text.secondary">{`${count(tokensOf(text))} tokens or so. ${has.length ? 'Filled in on each call:' : 'No placeholders: write {{name}} for a part that changes on each call.'}`}</Typography>
        {has.map((name) => <StatusChip key={name} label={name} tone="info" />)}
      </Stack>
      {lost.length > 0 && <Alert severity="warning">{`Keep ${lost.map((name) => `{{${name}}}`).join(', ')}: the AI feature fills this in.`}</Alert>}
    </Stack>
  );
}

type Props = Readonly<{
  record: PortalRecord | null;
  /** The placeholders its AI feature fills in. */
  required?: readonly string[];
  onDone: (p: PortalRecord) => void;
  onClose: () => void;
}>;

/** A new prompt, or a change to one (`record`). */
export function PromptDialog({ record, required = [], onDone, onClose }: Props) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const categories = useCategories();
  const [form, setForm] = useState(() => formOf(record, categories.initial('general')));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const feature = form.kind === 'feature';
  const set = (key: keyof PromptForm) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const field = (key: keyof PromptForm, label: string, help?: string, more: { required?: boolean; multiline?: boolean; minRows?: number } = {}) => (
    <TextField label={label} value={form[key]} onChange={set(key)} error={!!errors[key]} helperText={errors[key] ?? help} fullWidth {...more} />
  );
  const pick = (key: keyof PromptForm, label: string, options: ReadonlyArray<{ value: string; label: string }>) => (
    <TextField select label={label} value={form[key]} onChange={set(key)} fullWidth>
      {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
  return (
    <FormDialog
      title={record ? `Change ${str(record.values.title)}` : 'New prompt'}
      description={record && feature ? 'An AI feature sends this prompt: what you save is used from its next call.' : undefined}
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const c = check(record ? promptSchema : newPromptSchema, form);
        setErrors(c.errors);
        if (!c.ok) return;
        const { key, tags, ...values } = c.value;
        onDone(await saveRecord(org.slug, 'prompts', { ...values, key: key || null, tags: tagsOf(tags) }, record));
      }}
    >
      {field('title', 'Title', undefined, { required: true })}
      {!record && admin && pick('kind', 'Who uses it', [{ value: 'library', label: 'People, from the library' }, { value: 'feature', label: 'An AI feature, by its key' }])}
      {!record && feature && field('key', 'Key', 'What the feature reads it by, e.g. support.reply.system')}
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2 }}>
        {pick('category', 'Category', categories.offered(form.category))}
        {pick('role', 'Turn', [{ value: 'system', label: 'System: rules for the model' }, { value: 'user', label: 'User: what is asked' }])}
        {pick('status', 'Status', [{ value: 'draft', label: 'Draft' }, { value: 'approved', label: 'Approved' }])}
      </Stack>
      {field('prompt', 'Prompt', 'Write {{placeholders}} for the parts filled in on each call.', { required: true, multiline: true, minRows: 8 })}
      <TextNotes text={form.prompt} required={required} />
      {field('description', 'What it is for', undefined, { multiline: true, minRows: 2 })}
      <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2 }}>
        {field('model', 'Best with', 'A model id, e.g. gpt-4o-mini')}
        {field('tags', 'Tags', 'Separated by commas')}
      </Stack>
    </FormDialog>
  );
}
