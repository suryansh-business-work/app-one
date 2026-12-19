import {
  Card, Form, FormSelect, FormSubmit, FormSwitch, FormText, notifySuccess, type PortalRecord, type RecordPage, SectionHeader, useApi, usePortal, useSchemaForm,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import { listPath, num, saveRecord, str } from './api.ts';
import { AdminsOnly, Loading, Problem, useIsAdmin } from './common.tsx';
import { settingsSchema } from './schemas.ts';

const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function valuesOf(r: PortalRecord | null) {
  const v = r?.values ?? {};
  return {
    enabled: v.enabled !== false,
    period: str(v.period) || 'month',
    defaultPersonUsd: num(v.defaultPersonUsd) ?? 5,
    defaultPersonTokens: num(v.defaultPersonTokens),
    defaultChannelUsd: num(v.defaultChannelUsd) ?? 5,
    exemptFeatures: list(v.exemptFeatures).join(', '),
    emailAdmins: v.emailAdmins !== false,
    emailPeople: v.emailPeople !== false,
    alertEmails: list(v.alertEmails).join(', '),
    utcOffsetMinutes: num(v.utcOffsetMinutes) ?? 330,
    keepCallsDays: num(v.keepCallsDays) ?? 180,
    keepTexts: v.keepTexts === true,
  };
}

const PERIODS = [{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week (Monday to Sunday)' }, { value: 'month', label: 'Month' }];

function RulesForm({ current, onSaved }: Readonly<{ current: PortalRecord | null; onSaved: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(settingsSchema, {
    defaultValues: valuesOf(current),
    onSubmit: async (values) => {
      await saveRecord(org.slug, 'limit-settings', { name: 'default', ...values }, current);
      notifySuccess('Settings saved.');
      onSaved();
    },
  });
  return (
    <Form form={form} spacing={1.5} sx={{ maxWidth: 560 }}>
      <FormSwitch name="enabled" label="Stop calls when an allowance is used up" />
      <FormSelect name="period" label="Period" options={PERIODS} />
      <FormText name="defaultPersonUsd" label="USD per person" hint="Everyone without a limit of their own." />
      <FormText name="defaultPersonTokens" label="Tokens per person" hint="Empty: no token limit." />
      <FormText name="defaultChannelUsd" label="USD for web, mobile and portals, each" />
      <FormText name="exemptFeatures" label="Features never stopped" hint="Feature keys separated by commas, e.g. support.reply" />
      <FormSwitch name="emailAdmins" label="Email admins when someone is stopped" />
      <FormSwitch name="emailPeople" label="Email people when they are stopped" />
      <FormText name="alertEmails" label="Also alert" hint="Email addresses separated by commas." />
      <FormText name="utcOffsetMinutes" label="Minutes from UTC" hint="When days start: 330 for India, 0 for UTC, -300 for New York in winter." />
      <FormText name="keepCallsDays" label="Keep the call log for (days)" hint="Older calls are deleted every night; 35 to 730 days." />
      <FormSwitch name="keepTexts" label="Keep prompts and answers" />
      {form.watch('keepTexts') && <Alert severity="warning">Admins can read what people asked and what the AI answered. These texts may hold personal data.</Alert>}
      <FormSubmit color="primary" sx={{ alignSelf: 'flex-start' }}>Save settings</FormSubmit>
    </Form>
  );
}

/** How limits work for the whole organization: on or off, the period, the defaults, exempt features, alerts and the time zone periods are counted in. */
export function LimitSettings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const { data, error, reload } = useApi<RecordPage>(admin ? listPath(org.slug, 'limit-settings') : null);
  const current = data?.items.find((r) => r.values.name === 'default') ?? data?.items[0] ?? null;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The defaults every person and channel gets, how periods are counted, and how long calls are kept." />
      {!admin ? <AdminsOnly what="limit settings" /> : error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : <Card><RulesForm current={current} onSaved={reload} /></Card>}
    </Stack>
  );
}
