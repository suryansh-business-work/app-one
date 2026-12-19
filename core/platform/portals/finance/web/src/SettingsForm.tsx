/**
 * A card that edits some of the organization's finance settings (deductions, withdrawal minimums, payout schedule,
 * rentals, the startup dashboard's figures). Everyone sees the values; only owners and admins save them.
 */
import { Card, Form, FormNumber, FormSelect, FormSubmit, FormSwitch, FormText, moneyLabel, notifySuccess, useApi, useConfirm, usePortal, useSchemaForm, type AnySchema } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { saveSettings, settingsPath, type Settings, type SettingsAnswer } from './api.ts';
import { Loaded, useManager } from './common.tsx';

export type SettingField = {
  key: string;
  label: string;
  kind: 'number' | 'text' | 'bool' | 'select' | 'longtext';
  options?: Array<{ value: string; label: string }>;
  help?: string;
};

type Props = Readonly<{
  title: string;
  fields: SettingField[];
  schema: AnySchema;
  /** What to ask before saving a change that reaches further than this page; null when it does not. */
  warn?: (was: Settings, next: Settings) => string | null;
}>;

const asTyped = (f: SettingField, value: unknown): string | boolean => (f.kind === 'bool' ? value === true : String(value ?? ''));

export function SettingsForm(props: Props) {
  const { org } = usePortal();
  const loaded = useApi<SettingsAnswer>(settingsPath(org.slug));
  return <Loaded from={loaded}>{({ settings }) => <Fields {...props} settings={settings} />}</Loaded>;
}

function Fields({ title, fields, schema, warn, settings }: Props & Readonly<{ settings: Settings }>) {
  const { org } = usePortal();
  const manager = useManager();
  const confirm = useConfirm();
  const form = useSchemaForm(schema, {
    defaultValues: Object.fromEntries(fields.map((f) => [f.key, asTyped(f, settings[f.key])])) as Record<string, string | boolean>,
    onSubmit: async (values) => {
      const body: Settings = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value === '' ? null : value]));
      const question = warn?.(settings, body);
      if (question && !(await confirm({ title: 'Save this change?', message: question, confirmLabel: 'Save' }))) return;
      await saveSettings(org.slug, body);
      notifySuccess('Saved.');
    },
  });
  return (
    <Form form={form} label={title}>
      <Card title={title} action={manager && <FormSubmit size="small" />}>
        <Stack spacing={2}>
          {fields.map((f) => {
            const shared = { name: f.key, label: moneyLabel(f.label), hint: f.help, disabled: !manager };
            if (f.kind === 'bool') return <FormSwitch key={f.key} {...shared} />;
            if (f.kind === 'select') return <FormSelect key={f.key} {...shared} options={f.options} />;
            if (f.kind === 'number') return <FormNumber key={f.key} {...shared} />;
            return <FormText key={f.key} {...shared} multiline={f.kind === 'longtext'} minRows={f.kind === 'longtext' ? 3 : undefined} />;
          })}
        </Stack>
      </Card>
    </Form>
  );
}
