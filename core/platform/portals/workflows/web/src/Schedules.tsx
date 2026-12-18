import { Card, Empty, FormDialog, Loading, Problem, request, ScrollBox, SectionHeader, useApi, useConfirm, useDebounced, usePortal, withQuery } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useId, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { at, flowPage, runPage, type Catalog, type Schedule } from './api.ts';
import { Scroll, useAct, when } from './common.tsx';
import { InputsForm } from './Inputs.tsx';
import { DAYS, described, EVERY, read, written, type Plain } from './times.ts';

type Form = Omit<Schedule, 'id' | 'runs' | 'nextAt' | 'lastAt' | 'lastRun' | 'note'>;
const ZONES = Intl.supportedValuesOf('timeZone');
const blank = (): Form => ({
  workflow: '', name: '', cron: '0 9 * * *', zone: Intl.DateTimeFormat().resolvedOptions().timeZone, inputs: {}, startsOn: '', endsOn: '', maxRuns: 0,
  enabled: true, version: 0,
});

/** When it runs: every so often in words, or the five fields themselves. */
function When({ cron, onChange }: Readonly<{ cron: string; onChange: (cron: string) => void }>) {
  const [plain, setPlain] = useState<Plain>(() => read(cron));
  const set = (patch: Partial<Plain>) => {
    const next = { ...plain, ...patch };
    setPlain(next);
    if (next.every !== 'custom') onChange(written(next));
  };
  const number = (key: 'step' | 'minute' | 'day', label: string, min: number, max: number) => (
    <TextField type="number" size="small" label={label} value={plain[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} slotProps={{ htmlInput: { min, max } }} sx={{ width: 150 }} />
  );
  return (
    <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
      <TextField select size="small" label="Runs" value={plain.every} onChange={(e) => set({ every: e.target.value as Plain['every'] })} sx={{ minWidth: 170 }}>
        {Object.entries(EVERY).map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
      </TextField>
      {plain.every === 'minutes' && number('step', 'Minutes between', 1, 59)}
      {plain.every === 'hour' && number('minute', 'At minute', 0, 59)}
      {plain.every === 'month' && number('day', 'On day', 1, 31)}
      {['day', 'week', 'month'].includes(plain.every) && (
        <TextField type="time" size="small" label="At" value={plain.time} onChange={(e) => set({ time: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
      )}
      {plain.every === 'week' && (
        <ToggleButtonGroup size="small" value={plain.days} onChange={(_, days: string[]) => { if (days.length) set({ days }); }} aria-label="Days">
          {DAYS.map((d) => <ToggleButton key={d} value={d}>{d}</ToggleButton>)}
        </ToggleButtonGroup>
      )}
      {plain.every === 'custom' && (
        <TextField size="small" label="Minute, hour, day, month, weekday" value={cron} onChange={(e) => onChange(e.target.value)} helperText="Such as 30 9 * * mon-fri" sx={{ minWidth: 260 }} />
      )}
    </Stack>
  );
}

/** The next times, worked out by the server. */
function Next({ org, cron, zone }: Readonly<{ org: string; cron: string; zone: string }>) {
  const query = useDebounced(new URLSearchParams({ cron, zone }).toString(), 400);
  const { data, error } = useApi<{ next: Array<{ at: string; local: string }> }>(withQuery(at(org, 'flow-schedules/preview'), query));
  if (error) return <Typography variant="caption" color="error">{error.message}</Typography>;
  return <Typography variant="caption" color="text.secondary">{data ? `Next: ${data.next.map((n) => n.local.replace('T', ' ')).join(', ')}` : 'Working out the next times…'}</Typography>;
}

function ScheduleDialog({ org, old, workflows, onClose, onSaved }: Readonly<{
  org: string; old: Schedule | null; workflows: Catalog['workflows']; onClose: () => void; onSaved: () => void;
}>) {
  const [form, setForm] = useState<Form>(old ?? blank());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const zones = useId();
  const set = (patch: Partial<Form>) => setForm({ ...form, ...patch });
  const inputs = workflows.find((w) => w.id === form.workflow)?.inputs ?? [];
  const day = (key: 'startsOn' | 'endsOn', label: string) => (
    <TextField
      type="date" size="small" label={label} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} error={Boolean(errors[key])} helperText={errors[key]}
      slotProps={{ inputLabel: { shrink: true } }}
    />
  );
  return (
    <FormDialog
      title={old ? 'Change the schedule' : 'New schedule'} maxWidth="md" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        await request(at(org, old ? `flow-schedules/${old.id}` : 'flow-schedules'), { method: old ? 'PUT' : 'POST', body: form });
        onSaved();
        onClose();
      }}
    >
      <Stack spacing={1.5}>
        <TextField size="small" fullWidth required label="Name" value={form.name} onChange={(e) => set({ name: e.target.value })} error={Boolean(errors.name)} helperText={errors.name} />
        <TextField
          select size="small" fullWidth required label="Workflow" value={form.workflow} onChange={(e) => set({ workflow: e.target.value, inputs: {} })} error={Boolean(errors.workflow)}
          helperText={errors.workflow ?? (workflows.length ? undefined : 'Make a workflow live first.')}
        >
          {workflows.map((w) => <MenuItem key={w.id} value={w.id}>{w.name}</MenuItem>)}
        </TextField>
        <InputsForm inputs={inputs} values={form.inputs} errors={errors} onChange={(next) => set({ inputs: next })} />
        <When cron={form.cron} onChange={(cron) => set({ cron })} />
        {errors.cron && <Typography variant="caption" color="error">{errors.cron}</Typography>}
        <TextField size="small" fullWidth label="Time zone" value={form.zone} onChange={(e) => set({ zone: e.target.value })} error={Boolean(errors.zone)} helperText={errors.zone} slotProps={{ htmlInput: { list: zones } }} />
        <datalist id={zones}>{ZONES.map((z) => <option key={z} value={z} />)}</datalist>
        <Next org={org} cron={form.cron} zone={form.zone} />
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
          {day('startsOn', 'First day')}
          {day('endsOn', 'Last day')}
          <TextField
            type="number" size="small" label="Stop after so many runs" value={form.maxRuns} onChange={(e) => set({ maxRuns: Number(e.target.value) })} error={Boolean(errors.maxRuns)}
            helperText={errors.maxRuns ?? '0 = it goes on'} slotProps={{ htmlInput: { min: 0 } }}
          />
        </Stack>
        <FormControlLabel control={<Checkbox checked={form.enabled} onChange={(_, enabled) => set({ enabled })} />} label="On" />
      </Stack>
    </FormDialog>
  );
}

/** Live workflows on a clock. Owners and admins set them; everyone sees them. */
export function Schedules({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const { busy, act } = useAct();
  const { data, error, reload } = useApi<{ items: Schedule[]; mayManage: boolean }>(at(org.slug, 'flow-schedules'));
  const catalog = useApi<Catalog>(at(org.slug, 'flow-catalog'));
  const [open, setOpen] = useState<Schedule | 'new' | null>(null);
  const workflows = catalog.data?.workflows ?? [];
  const one = (id: string) => at(org.slug, `flow-schedules/${id}`);
  const toggle = async (s: Schedule) => {
    await act(() => request(one(s.id), { method: 'PUT', body: { ...s, enabled: !s.enabled } }));
    reload();
  };
  const remove = async (s: Schedule) => {
    if (!(await confirm({ title: `Delete ${s.name}?`, message: 'The workflow stays.', confirmLabel: 'Delete', destructive: true }))) return;
    await act(() => request(one(s.id), { method: 'DELETE' }), 'Deleted');
    reload();
  };
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="Workflows that start on their own at set times, in the time zone you choose."
        actions={data?.mayManage && <Button variant="contained" color="inherit" size="small" startIcon={<Add />} onClick={() => setOpen('new')}>New schedule</Button>}
      />
      {error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : data.items.length === 0 ? <Empty>No schedules yet.</Empty> : (
        <Card>
          <Scroll>
            <ScrollBox label="Schedules">
              <Table size="small" aria-label="Schedules">
                <TableHead>
                  <TableRow><TableCell>On</TableCell><TableCell>Schedule</TableCell><TableCell>When</TableCell><TableCell>Next</TableCell><TableCell>Last</TableCell><TableCell align="right">Runs</TableCell><TableCell /></TableRow>
                </TableHead>
                <TableBody>
                  {data.items.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell><Switch size="small" checked={s.enabled} disabled={busy || !data.mayManage} onChange={() => void toggle(s)} slotProps={{ input: { 'aria-label': `${s.name} is on` } }} /></TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{s.name}</Typography>
                        <Link component={RouterLink} to={flowPage(org.slug, s.workflow)} variant="caption" color="inherit">{workflows.find((w) => w.id === s.workflow)?.name ?? 'Its workflow'}</Link>
                        {s.note && <Typography variant="caption" color="error" component="div">{s.note}</Typography>}
                      </TableCell>
                      <TableCell>{described(s.cron)}<Typography variant="caption" color="text.secondary" component="div">{s.zone}</Typography></TableCell>
                      <TableCell>{when(s.nextAt)}</TableCell>
                      <TableCell>{s.lastRun ? <Link component={RouterLink} to={runPage(org.slug, s.lastRun)} color="inherit">{when(s.lastAt)}</Link> : '—'}</TableCell>
                      <TableCell align="right">{s.maxRuns ? `${s.runs} of ${s.maxRuns}` : s.runs}</TableCell>
                      <TableCell align="right">
                        {data.mayManage && (
                          <Box sx={{ whiteSpace: 'nowrap' }}>
                            <Button size="small" color="inherit" aria-label={`Change ${s.name}`} onClick={() => setOpen(s)}>Change</Button>
                            <Button size="small" color="error" aria-label={`Delete ${s.name}`} disabled={busy} onClick={() => void remove(s)}>Delete</Button>
                          </Box>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          </Scroll>
        </Card>
      )}
      {open && <ScheduleDialog org={org.slug} old={open === 'new' ? null : open} workflows={workflows} onClose={() => setOpen(null)} onSaved={reload} />}
    </Stack>
  );
}
