import { ApiError, canManage, Card, errorMessage, KeyValues, notifySuccess, request, useConfirm, usePortal, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { analyticsApi, type TrackingSettings as Settings } from './api.ts';
import { halves, Loaded } from './Shared.tsx';

/** Every offset a place on earth uses, in minutes east of UTC. */
const OFFSETS = [-720, -660, -600, -570, -540, -480, -420, -360, -300, -240, -210, -180, -150, -120, -60, 0, 60, 120, 180, 210, 240, 270, 300, 330, 345, 360, 390, 420, 480, 525, 540, 570, 600, 630, 660, 690, 720, 765, 780, 840];
const KEEP: Array<[string, string]> = [['', 'Keep everything'], ['30', '30 days'], ['90', '90 days'], ['180', '6 months'], ['365', '1 year'], ['730', '2 years'], ['1095', '3 years']];

/** 330 is "UTC+05:30". */
export function utcLabel(offset: number): string {
  const m = Math.abs(offset);
  return `UTC${offset < 0 ? '-' : '+'}${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean);
const keepLabel = (days: number | null) => KEEP.find(([v]) => v === String(days ?? ''))?.[1] ?? `${days} days`;

function Form({ saved, onSaved }: Readonly<{ saved: Settings; onSaved: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const [s, setS] = useState({
    collecting: saved.collecting,
    samplePercent: String(saved.samplePercent),
    goalEvents: saved.goalEvents.join('\n'),
    excludedEvents: saved.excludedEvents.join('\n'),
    excludedPaths: saved.excludedPaths.join('\n'),
    offset: String(saved.utcOffsetMinutes ?? ''),
    keep: String(saved.retentionDays ?? ''),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<typeof s>) => setS({ ...s, ...change });
  const note = (key: string, help: string) => ({ error: !!errors[key], helperText: errors[key] ?? help });
  const list = (key: 'goalEvents' | 'excludedEvents' | 'excludedPaths', label: string, help: string) => (
    <TextField multiline minRows={3} size="small" label={label} value={s[key]} onChange={(e) => set({ [key]: e.target.value })} {...note(key, help)} />
  );
  const keeps = KEEP.some(([v]) => v === s.keep) ? KEEP : [...KEEP, [s.keep, `${s.keep} days`]];

  const save = async () => {
    const next: Settings = {
      collecting: s.collecting,
      // Anything that is not a whole number is refused by the server's own check, with its message.
      samplePercent: /^\d{1,3}$/.test(s.samplePercent.trim()) ? Number(s.samplePercent) : 0,
      goalEvents: lines(s.goalEvents),
      excludedEvents: lines(s.excludedEvents),
      excludedPaths: lines(s.excludedPaths),
      utcOffsetMinutes: s.offset === '' ? null : Number(s.offset),
      retentionDays: s.keep === '' ? null : Number(s.keep),
    };
    const shorter = next.retentionDays !== null && next.retentionDays < (saved.retentionDays ?? Infinity);
    if (shorter && !(await confirm({ title: `Keep events for ${keepLabel(next.retentionDays)}?`, message: 'Older events and visits are deleted for good within a few hours, and from then on every day.', confirmLabel: 'Delete older events', destructive: true }))) return;
    if (saved.collecting && !next.collecting && !(await confirm({ title: 'Stop tracking?', message: 'No visit is counted until you switch tracking on again. What was collected stays.', confirmLabel: 'Stop tracking', destructive: true }))) return;
    setBusy(true);
    setErrors({});
    setProblem(null);
    try {
      await request(analyticsApi(org.slug, 'settings'), { method: 'PUT', body: next });
      notifySuccess('Tracking settings saved');
      onSaved();
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setProblem(errorMessage(error));
    }
    setBusy(false);
  };

  return (
    <Stack spacing={2}>
      <FormControlLabel control={<Switch checked={s.collecting} onChange={(e) => set({ collecting: e.target.checked })} />} label="Count visits and events" />
      <Box sx={halves}>
        <TextField
          size="small"
          label="Visitors to track (%)"
          value={s.samplePercent}
          onChange={(e) => set({ samplePercent: e.target.value })}
          slotProps={{ htmlInput: { inputMode: 'numeric' } }}
          {...note('samplePercent', 'Below 100, whole visitors are left out: paths stay complete, and counts are that part of the total.')}
        />
        <TextField select size="small" label="Keep events and visits for" value={s.keep} onChange={(e) => set({ keep: e.target.value })} {...note('retentionDays', 'Older ones are deleted by themselves.')} slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}>
          {keeps.map(([v, label]) => <MenuItem key={v} value={v}>{label}</MenuItem>)}
        </TextField>
        <TextField select size="small" label="Time zone of reports" value={s.offset} onChange={(e) => set({ offset: e.target.value })} {...note('utcOffsetMinutes', 'Where a day starts and ends. With one time zone, everyone sees the same numbers.')} slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}>
          <MenuItem value="">Each viewer’s own</MenuItem>
          {OFFSETS.map((o) => <MenuItem key={o} value={String(o)}>{utcLabel(o)}</MenuItem>)}
        </TextField>
        {list('goalEvents', 'Goal events', 'One event name a line, such as sign_up or booking_made.')}
        {list('excludedPaths', 'Pages to leave out', 'One path a line: /admin also leaves out everything under it.')}
        {list('excludedEvents', 'Events to leave out', 'One event name a line.')}
      </Box>
      {problem && <Alert severity="error">{problem}</Alert>}
      <Box><Button variant="contained" onClick={() => void save()} disabled={busy}>Save settings</Button></Box>
    </Stack>
  );
}

/** How visits are tracked: on or off, how much, what not, the goals, the days and how long they are kept. */
export function TrackingSettings() {
  const { org, session } = usePortal();
  const state = useApi<Settings>(analyticsApi(org.slug, 'settings'));
  return (
    <Card title="What is tracked">
      <Loaded state={state}>
        {(d) => (canManage(session, org) ? (
          <Form key={JSON.stringify(d)} saved={d} onSaved={state.reload} />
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
