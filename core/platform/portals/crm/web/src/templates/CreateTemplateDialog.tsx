/**
 * "New email template": first who it is for (lead emails or static), then name, slug, subject and description, with
 * an optional AI prompt that writes the first MJML. Duncit's `CreateTemplateDialog`.
 */
import { usePortal } from '@dashapp/platform-ui';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { audienceLabel, createTemplate, LEAD, slugify, STATIC, writeWithAi, type Template } from './api.ts';

const CHOICES = [
  { value: LEAD, title: 'Lead emails', hint: 'Personal emails to leads, with {{ first_name }}, {{ company }}, {{ city }} and the other lead variables.' },
  { value: STATIC, title: 'Static / no variables', hint: 'The same email for everyone: announcements and newsletters without lead details.' },
];

type Errors = Partial<Record<'name' | 'slug' | 'subject' | 'description' | 'form', string>>;

export function CreateTemplateDialog({ onClose, onCreated }: Readonly<{ onClose: () => void; onCreated: (t: Template) => void }>) {
  const { org } = usePortal();
  const [audience, setAudience] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [prompt, setPrompt] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  const ready = audience !== null && name.trim() !== '' && subject.trim() !== '';

  const create = async () => {
    if (!audience) return;
    const next: Errors = {};
    if (!name.trim()) next.name = 'Name is required.';
    if (!subject.trim()) next.subject = 'Subject is required.';
    const key = slug.trim() || slugify(name);
    if (!key) next.slug = 'Slug is required.';
    else if (slugify(key) !== key) next.slug = 'Use lowercase letters, digits and dashes, e.g. welcome-email.';
    setErrors(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const mjml = prompt.trim() ? (await writeWithAi(org.slug, prompt.trim(), null, audience)).mjml : undefined;
      const t = await createTemplate(org.slug, { name: name.trim(), slug: key, subject: subject.trim(), description: description.trim(), audience, mjml });
      onCreated(t);
    } catch (e) {
      const fields = (e as { fields?: Errors }).fields;
      setErrors({ ...(fields ?? {}), form: e instanceof Error ? e.message : 'Creating failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby="new-template-title">
      <DialogTitle id="new-template-title">New email template</DialogTitle>
      <DialogContent>
        {audience === null ? (
          <Stack spacing={1.5} sx={{ pt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">Who is this template for?</Typography>
            {CHOICES.map((c) => (
              <ButtonBase key={c.value} onClick={() => setAudience(c.value)} sx={{ textAlign: 'left', borderRadius: 2, border: 1, borderColor: 'divider', p: 2, display: 'block', '&:hover': { borderColor: 'primary.main' } }}>
                <Typography variant="subtitle2">{c.title}</Typography>
                <Typography variant="body2" color="text.secondary">{c.hint}</Typography>
              </ButtonBase>
            ))}
          </Stack>
        ) : (
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Typography variant="body2" color="text.secondary">Type:</Typography>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{audienceLabel(audience)}</Typography>
              <Button size="small" onClick={() => setAudience(null)} disabled={busy}>Change</Button>
            </Stack>
            {errors.form && <Alert severity="error">{errors.form}</Alert>}
            <TextField label="Name" required value={name} onChange={(e) => setName(e.target.value)} error={Boolean(errors.name)} helperText={errors.name} autoFocus />
            <TextField
              label="Slug" value={slug} onChange={(e) => setSlug(e.target.value)} placeholder={slugify(name) || 'welcome-email'}
              error={Boolean(errors.slug)} helperText={errors.slug ?? 'Stable code key. Auto-derived from name if left blank.'}
            />
            <TextField label="Subject" required value={subject} onChange={(e) => setSubject(e.target.value)} error={Boolean(errors.subject)} helperText={errors.subject ?? 'Variables {{ name }} are interpolated.'} />
            <TextField label="Description" value={description} onChange={(e) => setDescription(e.target.value)} />
            <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 1.5 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1 }}>
                <AutoAwesomeIcon fontSize="small" color="primary" />
                <Typography variant="subtitle2">Seed MJML with AI</Typography>
              </Stack>
              <TextField
                label="Prompt" fullWidth multiline minRows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)}
                placeholder="A festive offer email with a hero image and a call to action" helperText="Optional. Leave blank to start from the starter design."
              />
            </Box>
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        {audience !== null && !ready && <Typography variant="caption" color="text.secondary" sx={{ mr: 'auto', pl: 1 }}>Pick a type and fill name + subject.</Typography>}
        <Button color="inherit" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="contained" onClick={() => void create()} disabled={!ready || busy}>{busy ? 'Creating…' : 'Create'}</Button>
      </DialogActions>
    </Dialog>
  );
}
