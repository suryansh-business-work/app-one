import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useState, type FormEvent } from 'react';
import { t } from '../i18n/texts.ts';
import { ApiError, errorMessage, moduleApi, recordApi, request } from '../api.ts';
import { initialFormValues, validateForm, type FormValue, type FormValues } from '../fields.ts';
import { formatDateTime } from '../format.ts';
import { theme } from '../theme.ts';
import type { Module, PortalRecord, SessionApp } from '../types.ts';
import { FieldInput } from './FieldInput.tsx';
import { SourceChip } from './SourceChip.tsx';

type Props = Readonly<{
  org: string; module: Module; record: PortalRecord | null; apps: readonly SessionApp[];
  onSaved: (record: PortalRecord) => void; onClose: () => void;
  /** For a module written by its extension: the extension's route that takes a new record (`POST { values }`). */
  createUrl?: string;
}>;

/** The newer record a 409 answer carries, if any. */
function conflictRecord(error: unknown): PortalRecord | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const body = error.body as { current?: PortalRecord } | null;
  return body?.current ?? null;
}

/** Create or edit a record. The form is built from the module's fields and checked before it is sent. */
export function RecordDialog({ org, module, record, apps, onSaved, onClose, createUrl }: Props) {
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'), { noSsr: true });
  const [base, setBase] = useState(record);
  const [form, setForm] = useState<FormValues>(() => initialFormValues(module.fields, record));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<string | null>(null);
  const [conflict, setConflict] = useState<PortalRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const noun = module.singular.toLowerCase();
  const readOnly = module.writes === 'extension' && !(record === null && createUrl);

  const change = (key: string, value: FormValue) => {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!current[key]) return current;
      const { [key]: _, ...rest } = current;
      return rest;
    });
    setDirty(true);
  };

  /** Only offered while there is a conflict (the Reload button of its alert). */
  const reloadConflict = (current: PortalRecord) => {
    setBase(current);
    setForm(initialFormValues(module.fields, current));
    setConflict(null);
    setErrors({});
    setDirty(false);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (readOnly) return;
    setStatus(null);
    const { values, errors: found } = validateForm(module.fields, form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    try {
      const saved = base
        ? await request<PortalRecord>(recordApi(org, module.id, base.id), { method: 'PUT', body: { values, version: base.version } })
        : await request<PortalRecord>(createUrl ?? moduleApi(org, module.id), { method: 'POST', body: { values } });
      onSaved(saved);
    } catch (error) {
      const current = conflictRecord(error);
      if (current) setConflict(current);
      else if (error instanceof ApiError && Object.keys(error.fields).length > 0) {
        setErrors(error.fields);
        setStatus(error.message);
      } else setStatus(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onClose={saving ? undefined : onClose} fullWidth maxWidth="md" fullScreen={fullScreen} aria-labelledby="record-dialog-title">
      <form onSubmit={(event) => void save(event)} noValidate>
        <DialogTitle id="record-dialog-title">
          {readOnly ? module.singular : base ? t('Edit {{record}}', { record: noun }) : t('New {{record}}', { record: noun })}
          {base && <SourceChip source={base.source} apps={apps} />}
        </DialogTitle>
        <DialogContent dividers>
          {conflict && (
            <Alert severity="warning" sx={{ mb: 1.5 }} action={<Button color="inherit" onClick={() => reloadConflict(conflict)}>{t('Reload')}</Button>}>
              {t('Someone else changed this record. Reload to see their version (your changes here will be lost).')}
            </Alert>
          )}
          {readOnly && <Alert severity="info" sx={{ mb: 1.5 }}>{t("These records change only through this portal's own actions.")}</Alert>}
          <Box component="fieldset" disabled={readOnly} sx={{ border: 0, m: 0, p: 0, minWidth: 0, display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 2.5, alignItems: 'start', pt: 0.5 }}>
            {module.fields.map((field) => (
              <Box key={field.key} sx={{ gridColumn: field.type === 'longtext' || field.type === 'file' ? '1 / -1' : undefined, minWidth: 0 }}>
                <FieldInput
                  field={field} value={form[field.key] ?? ''} onChange={(value) => change(field.key, value)} error={errors[field.key]}
                  org={org} module={module.id} link={base?.refs?.[field.key]}
                />
              </Box>
            ))}
          </Box>
          {status && <Alert severity="error" sx={{ mt: 1.5 }}>{status}</Alert>}
          {base && (
            <Typography variant="caption" component="p" sx={{ mt: 1.5 }}>
              {t('Created by {{creator}} on {{created}} · Last changed by {{editor}} on {{changed}} · Version {{version}}', { creator: base.createdBy, created: formatDateTime(base.createdAt), editor: base.updatedBy, changed: formatDateTime(base.updatedAt), version: base.version })}
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={onClose} disabled={saving}>{readOnly ? t('Close') : t('Cancel')}</Button>
          {!readOnly && <Button type="submit" variant="contained" color="inherit" disabled={saving || (!!base && !dirty)}>{saving ? t('Saving…') : t('Save')}</Button>}
        </DialogActions>
      </form>
    </Dialog>
  );
}
