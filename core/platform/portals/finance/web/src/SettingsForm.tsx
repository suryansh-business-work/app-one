/**
 * A card that edits some of the organization's finance settings (deductions, withdrawal minimums, payout schedule,
 * rentals, the startup dashboard's figures). Everyone sees the values; only owners and admins save them.
 */
import { Card, check, moneyLabel, useApi, useConfirm, usePortal, type z } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { useEffect, useState } from 'react';
import { saveSettings, settingsPath, type Settings, type SettingsAnswer } from './api.ts';
import { Loading, Problem, useManager } from './common.tsx';

export type SettingField = {
  key: string;
  label: string;
  kind: 'number' | 'text' | 'bool' | 'select' | 'longtext';
  options?: Array<{ value: string; label: string }>;
  help?: string;
};

type Draft = Record<string, string | boolean>;

const draftOf = (fields: SettingField[], s: Settings): Draft =>
  Object.fromEntries(fields.map((f) => {
    const v = s[f.key];
    if (f.kind === 'bool') return [f.key, v === true];
    return [f.key, v === null || v === undefined ? '' : String(v)];
  }));

export function SettingsForm({ title, fields, schema, warn }: Readonly<{
  title: string;
  fields: SettingField[];
  schema: z.ZodType<Record<string, unknown>>;
  /** What to ask before saving a change that reaches further than this page; null when it does not. */
  warn?: (was: Settings, next: Settings) => string | null;
}>) {
  const { org } = usePortal();
  const manager = useManager();
  const confirm = useConfirm();
  const loaded = useApi<SettingsAnswer>(settingsPath(org.slug));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [state, setState] = useState<{ busy: boolean; saved: boolean; problem: string | null }>({ busy: false, saved: false, problem: null });

  useEffect(() => {
    if (loaded.data) setDraft(draftOf(fields, loaded.data.settings));
  }, [loaded.data, fields]);

  if (loaded.error && !loaded.data) return <Problem error={loaded.error} retry={loaded.reload} />;
  if (!draft) return <Loading />;

  const set = (key: string, value: string | boolean) => setDraft((old) => ({ ...old, [key]: value }));
  const save = async () => {
    const checked = check(schema, draft);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    const body: Settings = {};
    for (const f of fields) {
      const v = checked.value[f.key];
      body[f.key] = v === '' ? null : v;
    }
    const question = warn?.(loaded.data!.settings, body);
    if (question && !(await confirm({ title: 'Save this change?', message: question, confirmLabel: 'Save' }))) return;
    setState({ busy: true, saved: false, problem: null });
    try {
      await saveSettings(org.slug, body);
      setState({ busy: false, saved: true, problem: null });
    } catch (error) {
      const fieldErrors = (error as { fields?: Record<string, string> }).fields;
      if (fieldErrors) setErrors(fieldErrors);
      setState({ busy: false, saved: false, problem: (error as Error).message });
    }
  };

  return (
    <Card title={title} action={manager && <Button variant="contained" color="inherit" size="small" disabled={state.busy} onClick={() => void save()}>{state.busy ? 'Saving…' : 'Save'}</Button>}>
      <Stack spacing={1.5}>
        {state.saved && <Alert severity="success">Saved.</Alert>}
        {state.problem && <Alert severity="error">{state.problem}</Alert>}
        {fields.map((f) => {
          const value = draft[f.key];
          if (f.kind === 'bool') {
            return (
              <FormControlLabel
                key={f.key}
                control={<Switch checked={value === true} disabled={!manager} onChange={(e) => set(f.key, e.target.checked)} />}
                label={moneyLabel(f.label)}
              />
            );
          }
          return (
            <TextField
              key={f.key}
              label={moneyLabel(f.label)}
              value={value}
              select={f.kind === 'select'}
              type={f.kind === 'number' ? 'number' : 'text'}
              multiline={f.kind === 'longtext'}
              minRows={f.kind === 'longtext' ? 3 : undefined}
              disabled={!manager}
              onChange={(e) => set(f.key, e.target.value)}
              error={Boolean(errors[f.key])}
              helperText={errors[f.key] ?? f.help}
              size="small"
              fullWidth
            >
              {f.options?.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
            </TextField>
          );
        })}
      </Stack>
    </Card>
  );
}
