import { FormText, useSchemaForm } from '@dashapp/platform-ui';
import { LinearProgress, Typography } from '@mui/material';
import { useState } from 'react';
import { uploadTo, type Result } from './api.ts';
import { FileButton } from './FileButton.tsx';
import { uploadSchema } from './schemas.ts';
import { Said, StayDialog } from './StayDialog.tsx';
import type { Connection } from './types.ts';

/** Uploads one file through a storage connection: proof that it stores and serves files. Logged under Deliveries. */
export function UploadDialog({ org, connection, onClose, onDone }: Readonly<{ org: string; connection: Connection; onClose: () => void; onDone: () => void }>) {
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<(Result & { url?: string | null }) | null>(null);
  const form = useSchemaForm(uploadSchema, {
    defaultValues: { file: null as File | null, folder: 'dashapp-test' },
    onSubmit: async ({ file, folder }) => {
      setResult(null);
      setProgress(0);
      setResult(await uploadTo(org, connection.id, file, folder, setProgress));
      onDone();
    },
  });
  return (
    <StayDialog form={form} title={`Upload · ${connection.name}`} submitLabel="Upload" busyLabel="Uploading…" onClose={onClose}>
      {result && <Said ok={result.ok} message={result.message} href={result.url} />}
      <Typography variant="body2" color="text.secondary">Up to 25 MB. The file goes to the provider and comes back with its public link.</Typography>
      <FileButton name="file" label="File to upload" disabled={form.busy} />
      <FormText name="folder" label="Folder" hint="Inside the storage; leave blank for the top." />
      {form.busy && <LinearProgress variant="determinate" value={progress * 100} aria-label="Upload progress" />}
    </StayDialog>
  );
}
