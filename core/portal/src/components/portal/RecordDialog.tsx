import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import type { z } from 'zod';
import { buildRecordSchema } from '../../../server/portals/recordSchema.ts';
import type { ModuleDef } from '../../../server/portals/types.ts';
import { api, ApiError } from '../../api.ts';
import { formatDateTime } from '../../dates.tsx';
import { initialFormValues, type FormValues, type RecordView, type SecretView } from './api.ts';
import { FieldInput } from './FieldInput.tsx';

type Props = Readonly<{ module: ModuleDef; basePath: string; record: RecordView | null; onSaved: (record: RecordView) => void; onClose: () => void }>;

/** Create or edit a record. The form is built from the module's fields and validated with the server's own schema. */
export function RecordDialog({ module, basePath, record, onSaved, onClose }: Props) {
  const mode = record ? 'update' : 'create';
  const schema = buildRecordSchema(module.fields, mode) as unknown as z.ZodType<FormValues, FormValues>;
  const [status, setStatus] = useState<string | null>(null);
  const { control, handleSubmit, setError, formState: { errors, isSubmitting, isDirty } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: initialFormValues(module.fields, record),
  });

  // `values` are already normalized by the shared schema; the server validates them again.
  const save = handleSubmit(async (values) => {
    setStatus(null);
    try {
      const saved = record
        ? await api<RecordView>(`${basePath}/${record.id}`, { method: 'PUT', body: { version: record.version, values } })
        : await api<RecordView>(basePath, { method: 'POST', body: { values } });
      onSaved(saved);
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length > 0) {
        for (const [field, message] of Object.entries(error.fields)) setError(field, { message });
      } else setStatus(error instanceof Error ? error.message : 'Save failed');
    }
  });

  return (
    <Dialog open onClose={isSubmitting ? undefined : onClose} fullWidth maxWidth="md" aria-labelledby="record-title">
      <form onSubmit={(event) => void save(event)} noValidate>
        <DialogTitle id="record-title">{record ? `Edit ${module.singular.toLowerCase()}` : `New ${module.singular.toLowerCase()}`}</DialogTitle>
        <DialogContent dividers>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5, alignItems: 'start' }}>
            {module.fields.map((field) => (
              <Box key={field.key} sx={{ gridColumn: field.type === 'longtext' ? '1 / -1' : undefined }}>
                <Controller
                  name={field.key} control={control}
                  render={({ field: input }) => (
                    <FieldInput field={field} value={input.value} onChange={input.onChange} error={errors[field.key]?.message}
                      saved={field.type === 'secret' ? (record?.values[field.key] as SecretView | undefined) : undefined} />
                  )}
                />
              </Box>
            ))}
          </Box>
          {status && <Alert severity="error" sx={{ mt: 2 }}>{status}</Alert>}
          {record && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
              Created by {record.createdBy} on {formatDateTime(record.createdAt)} · Last changed by {record.updatedBy} on {formatDateTime(record.updatedAt)} · Version {record.version}
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>Cancel</Button>
          <Button type="submit" variant="contained" disabled={isSubmitting || (!!record && !isDirty)}>{isSubmitting ? 'Saving…' : 'Save'}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
