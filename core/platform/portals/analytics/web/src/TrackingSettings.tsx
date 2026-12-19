import {
  Card, Form, FormSelect, FormSubmit, FormSwitch, FormText, KeyValues, notifySuccess, request, rules, useApi, useConfirm, usePortal, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import { analyticsApi, type TrackingSettings as Settings } from './api.ts';
import { useRight } from './rights.ts';
import { halves, Loaded } from './Shared.tsx';

/** Every offset a place on earth uses, in minutes east of UTC. */
const OFFSETS = [-720, -660, -600, -570, -540, -480, -420, -360, -300, -240, -210, -180, -150, -120, -60, 0, 60, 120, 180, 210, 240, 270, 300, 330, 345, 360, 390, 420, 480, 525, 540, 570, 600, 630, 660, 690, 720, 765, 780, 840];
const KEEP: Array<[number, string]> = [[30, '30 days'], [90, '90 days'], [180, '6 months'], [365, '1 year'], [730, '2 years'], [1095, '3 years']];
const EVERYTHING = 'Keep everything';

/** 330 is "UTC+05:30". */
export function utcLabel(offset: number): string {
  const m = Math.abs(offset);
  return `UTC${offset < 0 ? '-' : '+'}${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

const keepLabel = (days: number | null) => (days === null ? EVERYTHING : KEEP.find(([d]) => d === days)?.[1] ?? `${days} days`);

const lines = y.array(y.string().defined()).defined().transform((_, typed: string) => typed.split('\n').map((l) => l.trim()).filter(Boolean));
const chosen = y.number().nullable().default(null);
const schema = y.object({
  collecting: y.boolean().defined(), samplePercent: rules.whole(1, 100, 'Use 1 to 100 percent.'),
  goalEvents: lines, excludedEvents: lines, excludedPaths: lines, utcOffsetMinutes: chosen, retentionDays: chosen, membersSeePeople: y.boolean().defined(), reasonToOpenPeople: y.boolean().defined(), keepNames: y.boolean().defined(),
});

function SettingsForm({ saved, onSaved }: Readonly<{ saved: Settings; onSaved: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const form = useSchemaForm(schema, {
    defaultValues: { ...saved, goalEvents: saved.goalEvents.join('\n'), excludedEvents: saved.excludedEvents.join('\n'), excludedPaths: saved.excludedPaths.join('\n') },
    onSubmit: async (next) => {
      const shorter = next.retentionDays !== null && next.retentionDays < (saved.retentionDays ?? Infinity);
      if (shorter && !(await confirm({ title: `Keep events for ${keepLabel(next.retentionDays)}?`, message: 'Older events and visits are deleted for good within a few hours, and from then on every day.', confirmLabel: 'Delete older events', destructive: true }))) return;
      if (saved.collecting && !next.collecting && !(await confirm({ title: 'Stop tracking?', message: 'No visit is counted until you switch tracking on again. What was collected stays.', confirmLabel: 'Stop tracking', destructive: true }))) return;
      await request(analyticsApi(org.slug, 'settings'), { method: 'PUT', body: next });
      notifySuccess('Tracking settings saved');
      onSaved();
    },
  });
  const days = KEEP.map(([d]) => d);
  const kept = saved.retentionDays === null || days.includes(saved.retentionDays) ? days : [...days, saved.retentionDays];

  return (
    <Form form={form}>
      <FormSwitch name="collecting" label="Count visits and events" />
      <Box sx={halves}>
        <FormText name="samplePercent" label="Visitors to track (%)" hint="Below 100, whole visitors are left out: paths stay complete, and counts are that part of the total." slotProps={{ htmlInput: { inputMode: 'numeric' } }} />
        <FormSelect name="retentionDays" label="Keep events and visits for" none={EVERYTHING} options={kept.map((d) => ({ value: String(d), label: keepLabel(d) }))} hint="Older ones are deleted by themselves." />
        <FormSelect name="utcOffsetMinutes" label="Time zone of reports" none="Each viewer’s own" options={OFFSETS.map((o) => ({ value: String(o), label: utcLabel(o) }))} hint="Where a day starts and ends. With one time zone, everyone sees the same numbers." />
        <FormText name="goalEvents" label="Goal events" hint="One event name a line, such as sign_up or booking_made." multiline minRows={3} />
        <FormText name="excludedPaths" label="Pages to leave out" hint="One path a line: /admin also leaves out everything under it." multiline minRows={3} />
        <FormText name="excludedEvents" label="Events to leave out" hint="One event name a line." multiline minRows={3} />
      </Box>
      <FormSwitch name="membersSeePeople" label="Members may look at single people" hint="Off: they see reports without names, until somebody gives them access under Data access." />
      <FormSwitch name="reasonToOpenPeople" label="Ask for a reason before somebody’s page opens" hint="The audit log keeps who opened whom, when and why." />
      <FormSwitch name="keepNames" label="Keep names, email addresses and phone numbers" hint="So that you find a person by them under Users. Your apps send them when somebody signs in. Off: what was kept is deleted." />
      <FormSubmit color="primary" sx={{ alignSelf: 'flex-start' }}>Save settings</FormSubmit>
    </Form>
  );
}

/** How visits are tracked: on or off, how much, what not, the goals, the days and how long they are kept. */
export function TrackingSettings() {
  const { org } = usePortal();
  const may = useRight('settings');
  const state = useApi<Settings>(analyticsApi(org.slug, 'settings'));
  return (
    <Card title="What is tracked">
      <Loaded state={state}>
        {(d) => (may ? (
          <SettingsForm key={JSON.stringify(d)} saved={d} onSaved={state.reload} />
        ) : (
          <KeyValues
            columns={3}
            items={[
              ['Tracking', d.collecting ? 'On' : 'Stopped'],
              ['Visitors tracked', `${d.samplePercent}%`],
              ['Kept for', keepLabel(d.retentionDays)],
              ['Time zone', d.utcOffsetMinutes === null ? 'Each viewer’s own' : utcLabel(d.utcOffsetMinutes)],
              ['Goal events', d.goalEvents.join(', ')],
              ['Left out', [...d.excludedPaths, ...d.excludedEvents].join(', ')],
            ]}
          />
        ))}
      </Loaded>
    </Card>
  );
}
