import { FormSelect, FormText, useSchemaForm } from '@dashapp/platform-ui';
import { Alert, Typography } from '@mui/material';
import { useState } from 'react';
import { requestIntegration } from './api.ts';
import { requestSchema } from './schemas.ts';
import { StayDialog } from './StayDialog.tsx';
import type { Group } from './types.ts';

/** Asks the dashapp team for a provider that is not offered yet. The answer comes back under Requests. */
export function RequestDialog({ org, groups, initialGroup, onClose }: Readonly<{ org: string; groups: Group[]; initialGroup: string; onClose: () => void }>) {
  const [sent, setSent] = useState(false);
  const form = useSchemaForm(requestSchema, {
    defaultValues: { title: '', group: initialGroup, website: '', details: '' },
    onSubmit: async (values) => {
      await requestIntegration(org, values);
      setSent(true);
    },
  });
  return (
    <StayDialog form={form} title="Request an integration" submitLabel="Send request" busyLabel="Sending…" closeLabel={sent ? 'Close' : 'Cancel'} done={sent} onClose={onClose}>
      {sent ? <Alert severity="success">Sent to the dashapp team. Follow it, and their answer, under Requests.</Alert> : (
        <>
          <Typography variant="body2" color="text.secondary">Missing a provider? Tell us which one and what it should do here.</Typography>
          <FormText name="title" label="Integration" required placeholder="e.g. Zoho Mail" />
          <FormSelect name="group" label="Kind" options={[...groups.map((g) => ({ value: g.id, label: g.name })), { value: 'other', label: 'Something else' }]} />
          <FormText name="website" label="Website or API docs" type="url" placeholder="https://" />
          <FormText name="details" label="What should it do?" multiline minRows={3} />
        </>
      )}
    </StayDialog>
  );
}
