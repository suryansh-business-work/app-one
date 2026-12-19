/**
 * "New email template": first who it is for (lead emails or static), then name, slug, subject and description, with
 * an optional AI prompt that writes the first MJML.
 */
import { FormDialog, FormText, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { newTemplateSchema } from '../schemas.ts';
import { createTemplate, LEAD, slugify, STATIC, writeWithAi, type Template } from './api.ts';

const CHOICES = [
  { value: LEAD, title: 'Lead emails', hint: 'Personal emails to leads, with {{ first_name }}, {{ company }}, {{ city }} and the other lead variables.' },
  { value: STATIC, title: 'Static / no variables', hint: 'The same email for everyone: announcements and newsletters without lead details.' },
];

export function CreateTemplateDialog({ onClose, onCreated }: Readonly<{ onClose: () => void; onCreated: (t: Template) => void }>) {
  const { org } = usePortal();
  const [audience, setAudience] = useState<string | null>(null);
  const form = useSchemaForm(newTemplateSchema, {
    defaultValues: { name: '', slug: '', subject: '', description: '', prompt: '' },
    onSubmit: async ({ prompt, slug, ...values }) => {
      const mjml = prompt ? (await writeWithAi(org.slug, prompt, null, audience!)).mjml : undefined;
      onCreated(await createTemplate(org.slug, { ...values, slug: slug || slugify(values.name), audience: audience!, mjml }));
    },
  });

  return (
    <FormDialog title="New email template" submitLabel="Create" busyLabel="Creating…" form={form} disabled={audience === null} onClose={onClose}>
        {audience === null ? (
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">Who is this template for?</Typography>
            {CHOICES.map((c) => (
              <ButtonBase key={c.value} onClick={() => setAudience(c.value)} sx={{ textAlign: 'left', borderRadius: 2, border: 1, borderColor: 'divider', p: 2, display: 'block', '&:hover': { borderColor: 'primary.main' } }}>
                <Typography variant="subtitle2">{c.title}</Typography>
                <Typography variant="body2" color="text.secondary">{c.hint}</Typography>
              </ButtonBase>
            ))}
          </Stack>
        ) : (
          <Stack spacing={2}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Typography variant="body2" color="text.secondary">Type:</Typography>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{CHOICES.find((c) => c.value === audience)!.title}</Typography>
              <Button size="small" onClick={() => setAudience(null)} disabled={form.busy}>Change</Button>
            </Stack>
            <FormText name="name" label="Name" required autoFocus />
            <FormText name="slug" label="Slug" placeholder={slugify(form.watch('name')) || 'welcome-email'} hint="Stable code key. Auto-derived from name if left blank." />
            <FormText name="subject" label="Subject" required hint="Variables {{ name }} are interpolated." />
            <FormText name="description" label="Description" />
            <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2, p: 1.5 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 1 }}>
                <AutoAwesomeIcon fontSize="small" color="primary" />
                <Typography variant="subtitle2">Seed MJML with AI</Typography>
              </Stack>
              <FormText
                name="prompt" label="Prompt" multiline minRows={2} placeholder="A festive offer email with a hero image and a call to action"
                hint="Optional. Leave blank to start from the starter design."
              />
            </Box>
          </Stack>
        )}
    </FormDialog>
  );
}
