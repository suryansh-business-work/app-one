/** Settings: which levels are kept and for how long, how long message logs stay, and the targets of the Monitoring page. */
import {
  canManage, Card, Form, FormNumber, FormSubmit, FormSwitch, Loading, notifySuccess, Problem, SectionHeader, useApi, useConfirm, usePortal, useSchemaForm,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { saveSettings, settingsPath, type LogSettings, type Targets } from './api.ts';
import { settingsSchema } from './schemas.ts';

const LEVELS = [['error', 'Errors'], ['warn', 'Warnings'], ['info', 'Info'], ['debug', 'Debug']] as const;
const TARGETS: Array<{ key: keyof Targets; label: string; help: string; share?: boolean }> = [
  { key: 'errorsPerDay', label: 'Errors a day', help: 'At most. Empty for no target.' },
  { key: 'deliveryRate', label: 'Messages delivered (%)', help: 'At least. Empty for no target.', share: true },
  { key: 'paymentSuccess', label: 'Payments captured (%)', help: 'At least. Empty for no target.', share: true },
  { key: 'blockedPerDay', label: 'Blocked requests a day', help: 'At most. Empty for no target.' },
];

export function Settings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<LogSettings>(settingsPath(org.slug));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What is kept of the logs, and what you aim for." />
      {data ? <SettingsForm saved={data} reload={reload} /> : error ? <Problem error={error} retry={reload} /> : <Loading />}
    </Stack>
  );
}

const round = (v: number) => String(Math.round(v * 1e6) / 1e6);
const valuesOf = ({ levels, messageDays, targets }: LogSettings) => ({
  on: Object.fromEntries(LEVELS.map(([id]) => [id, levels[id]!.on])),
  levels: Object.fromEntries(LEVELS.map(([id]) => [id, String(levels[id]!.days)])),
  messageDays: String(messageDays),
  targets: Object.fromEntries(TARGETS.map(({ key, share }) => {
    const v = targets[key];
    return [key, v === null ? '' : round(share ? v * 100 : v)];
  })),
});

/** Does it keep anything for fewer days than before? Those logs go for good. */
function keepsLess(before: LogSettings, after: LogSettings): boolean {
  const forever = (days: number) => days || Infinity;
  return forever(after.messageDays) < forever(before.messageDays)
    || LEVELS.some(([id]) => forever(after.levels[id]!.days) < forever(before.levels[id]!.days));
}

function SettingsForm({ saved, reload }: Readonly<{ saved: LogSettings; reload: () => void }>) {
  const { org, session } = usePortal();
  const confirm = useConfirm();
  const manager = canManage(session, org);
  const form = useSchemaForm(settingsSchema, {
    defaultValues: valuesOf(saved),
    onSubmit: async ({ on, levels, messageDays, targets: { deliveryRate, paymentSuccess, ...targets } }) => {
      const part = (percent: number | null) => (percent === null ? null : percent / 100);
      const next: LogSettings = {
        levels: Object.fromEntries(LEVELS.map(([id]) => [id, { on: on[id], days: levels[id] }])),
        messageDays,
        targets: { ...targets, deliveryRate: part(deliveryRate), paymentSuccess: part(paymentSuccess) },
      };
      if (keepsLess(saved, next) && !(await confirm({ title: 'Keep logs for less time?', message: 'Older logs are deleted for good at the next daily clean-up.', confirmLabel: 'Save', destructive: true }))) return;
      await saveSettings(org.slug, next);
      notifySuccess('Saved.');
      reload();
    },
  });
  const days = (label: string, name: string) => (
    <FormNumber name={name} label={label} disabled={!manager} hint="0 keeps them for ever." slotProps={{ htmlInput: { min: 0, max: 3650, step: 1 } }} sx={{ flex: '1 1 200px' }} />
  );
  return (
    <Form form={form} label="Log settings">
      {!manager && <Alert severity="info">Only the organization&apos;s owners and admins change these.</Alert>}
      <Card title="Logs of the apps">
        <Stack spacing={2}>
          {LEVELS.map(([id, label]) => (
            <Stack key={id} direction="row" sx={{ gap: 2, flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <Box sx={{ flex: '1 1 160px' }}><FormSwitch name={`on.${id}`} label={`Keep ${label.toLowerCase()}`} disabled={!manager} /></Box>
              {days(`${label}: days kept`, `levels.${id}`)}
            </Stack>
          ))}
        </Stack>
      </Card>
      <Card title="Message logs">
        <Stack direction="row">{days('Messages: days kept', 'messageDays')}</Stack>
      </Card>
      <Card title="Targets of the Monitoring page">
        <Stack direction="row" sx={{ gap: 2, flexWrap: 'wrap' }}>
          {TARGETS.map(({ key, label, help, share }) => (
            <FormNumber
              key={key} name={`targets.${key}`} label={label} disabled={!manager} hint={help}
              slotProps={{ htmlInput: { min: 0, max: share ? 100 : undefined, step: 'any' } }} sx={{ flex: '1 1 200px' }}
            />
          ))}
        </Stack>
      </Card>
      {manager && <FormSubmit sx={{ alignSelf: 'flex-start' }} />}
    </Form>
  );
}
