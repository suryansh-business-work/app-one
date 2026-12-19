/** HR settings: employee codes, new-hire defaults, the working week, the leave year, the pay calendar and the salary template. */
import { Card, SectionHeader, check, errorMessage, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import FormHelperText from '@mui/material/FormHelperText';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { hrApi, hrPut, parseJson, text, type Rec } from '../api.ts';
import { Choice, Field, Loaded, NoAccess, Row, useHr } from '../common.tsx';
import { LINE_KIND, MONTHS, PAY_TIMING, WEEKDAYS, options } from '../labels.ts';
import { CALC, type Calc, type TemplateLine } from '../people/template.ts';
import { SETTINGS_LIMITS as S, settingsSchema, type SettingsValues, type TemplateRow } from './schemas.ts';

type Errors = Record<string, string>;
const ZONES = Intl.supportedValuesOf('timeZone');

export function Settings({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const state = useApi<{ settings: Rec }>(canAct ? hrApi(org, 'settings') : null);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Employee codes, defaults for new hires, the working week, the leave year and the pay calendar." />
      {canAct ? (
        <Loaded state={state}>{(data) => <SettingsForm key={data.settings.version} org={org} settings={data.settings} onSaved={state.reload} />}</Loaded>
      ) : <NoAccess />}
    </Stack>
  );
}

/** The form's values from the stored record. */
export function settingsValues(rec: Rec): SettingsValues {
  const n = (key: string, fallback: number | '') => {
    const v = rec.values[key];
    return typeof v === 'number' ? String(v) : String(fallback);
  };
  const list = (key: string) => (Array.isArray(rec.values[key]) ? (rec.values[key] as string[]) : []);
  return {
    codePrefix: text(rec, 'codePrefix') || 'EMP',
    codeDigits: n('codeDigits', 4),
    nextCode: n('nextCode', 1),
    defaultNoticeDays: n('defaultNoticeDays', 30),
    probationMonths: n('probationMonths', 6),
    departments: list('departments'),
    locations: list('locations'),
    weeklyOffDays: list('weeklyOffDays'),
    leaveYearStartMonth: text(rec, 'leaveYearStartMonth') || '1',
    backdateDays: n('backdateDays', 30),
    trackingStartYear: n('trackingStartYear', ''),
    payTiming: text(rec, 'payTiming') || 'same-month',
    payDay: n('payDay', 30),
    draftLeadDays: n('draftLeadDays', 5),
    autoDraft: rec.values.autoDraft === true,
    managerDecides: rec.values.managerDecides === true,
    timeZone: text(rec, 'timeZone'),
    targetReminders: rec.values.targetReminders !== false,
    targetRemindBefore: n('targetRemindBefore', 3),
    targetRemindAfter: n('targetRemindAfter', 3),
    salaryTemplate: parseJson<TemplateLine[]>(rec.values.salaryTemplate, []).map((l) => ({
      label: l.label, kind: l.kind, calc: l.calc ?? 'fixed', amount: l.amount ? String(l.amount) : '', targetLinked: l.targetLinked === true,
    })),
  };
}

function SettingsForm({ org, settings, onSaved }: Readonly<{ org: string; settings: Rec; onSaved: () => void }>) {
  const [value, setValue] = useState<SettingsValues>(() => settingsValues(settings));
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (patch: Partial<SettingsValues>) => setValue({ ...value, ...patch });

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setMessage(null);
    const result = check(settingsSchema, value);
    setErrors(result.errors);
    if (!result.ok) { setMessage({ ok: false, text: 'Check the highlighted fields.' }); return; }
    setBusy(true);
    try {
      await hrPut(org, 'settings', { values: result.value });
      setMessage({ ok: true, text: 'Settings saved.' });
      onSaved();
    } catch (e) {
      const fields = (e as { fields?: Errors }).fields;
      if (fields && Object.keys(fields).length) setErrors(fields);
      setMessage({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const offDays = new Set(value.weeklyOffDays);
  const toggleDay = (day: string) => set({ weeklyOffDays: WEEKDAYS.map(([d]) => d).filter((d) => (d === day ? !offDays.has(d) : offDays.has(d))) });
  const setRow = (i: number, patch: Partial<TemplateRow>) => set({ salaryTemplate: value.salaryTemplate.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

  return (
    <Box component="form" onSubmit={save} noValidate>
      <Stack spacing={2}>
        <Card title="Employee codes">
          <Stack spacing={1.5}>
            <Row>
              <Field label="Code prefix" value={value.codePrefix} onChange={(codePrefix) => set({ codePrefix: codePrefix.toUpperCase() })} error={errors.codePrefix} maxLength={S.prefixMax} />
              <Field label="Digits in the code" value={value.codeDigits} onChange={(codeDigits) => set({ codeDigits })} error={errors.codeDigits} type="number" />
            </Row>
            <Field label="Next code number" value={value.nextCode} onChange={(nextCode) => set({ nextCode })} error={errors.nextCode} type="number"
              help={`The next hire gets ${value.codePrefix || 'EMP'}-${(value.nextCode || '1').padStart(Number(value.codeDigits) || 4, '0')}.`} />
          </Stack>
        </Card>

        <Card title="New hires">
          <Stack spacing={1.5}>
            <Row>
              <Field label="Notice period (days)" value={value.defaultNoticeDays} onChange={(defaultNoticeDays) => set({ defaultNoticeDays })} error={errors.defaultNoticeDays} type="number" />
              <Field label="Probation (months)" value={value.probationMonths} onChange={(probationMonths) => set({ probationMonths })} error={errors.probationMonths} type="number" />
            </Row>
            <TagList label="Departments" values={value.departments} onChange={(departments) => set({ departments })} error={errors.departments} />
            <TagList label="Locations" values={value.locations} onChange={(locations) => set({ locations })} error={errors.locations} />
          </Stack>
        </Card>

        <Card title="Work week and leave">
          <Stack spacing={1.5}>
            <Box>
              <Typography variant="body2" color="text.secondary">Weekly days off</Typography>
              <FormGroup row>
                {WEEKDAYS.map(([day, name]) => (
                  <FormControlLabel key={day} label={name} control={<Checkbox checked={offDays.has(day)} onChange={() => toggleDay(day)} />} />
                ))}
              </FormGroup>
              {errors.weeklyOffDays && <FormHelperText error>{errors.weeklyOffDays}</FormHelperText>}
            </Box>
            <Row>
              <Choice label="Leave year starts in" value={value.leaveYearStartMonth} onChange={(leaveYearStartMonth) => set({ leaveYearStartMonth })}
                options={MONTHS.map((m, i) => [String(i + 1), m])} error={errors.leaveYearStartMonth} />
              <Field label="Leave can be backdated by (days)" value={value.backdateDays} onChange={(backdateDays) => set({ backdateDays })} error={errors.backdateDays} type="number" />
            </Row>
            <Field label="Balances tracked from leave year" value={value.trackingStartYear} onChange={(trackingStartYear) => set({ trackingStartYear })} error={errors.trackingStartYear}
              type="number" help="Leave before this year does not count against balances. Leave empty to count everything." />
            <Box>
              <FormControlLabel label="A manager’s answer decides leave" control={<Checkbox checked={value.managerDecides} onChange={(e) => set({ managerDecides: e.target.checked })} />} />
              <FormHelperText>Otherwise HR sees what the manager answered and decides. Leave the balance does not cover always waits for HR.</FormHelperText>
            </Box>
          </Stack>
        </Card>

        <Card title="Time zone">
          <Autocomplete size="small" options={value.timeZone && !ZONES.includes(value.timeZone) ? [value.timeZone, ...ZONES] : ZONES} value={value.timeZone || null}
            onChange={(_, timeZone) => set({ timeZone: timeZone ?? '' })}
            renderInput={(params) => (
              <TextField {...params} label="Time zone" error={!!errors.timeZone}
                helperText={errors.timeZone ?? 'Decides which day it is for joiners, leavers, leave and pay. It follows the app settings of Admin when they change; empty is UTC.'} />
            )} />
        </Card>

        <Card title="Target reminders">
          <Stack spacing={1.5}>
            <FormControlLabel label="Remind people to report on their targets" control={<Checkbox checked={value.targetReminders} onChange={(e) => set({ targetReminders: e.target.checked })} />} />
            <Row>
              <Field label="Start (days before the due day)" value={value.targetRemindBefore} onChange={(targetRemindBefore) => set({ targetRemindBefore })} error={errors.targetRemindBefore} type="number" disabled={!value.targetReminders} />
              <Field label="Stop (days after the due day)" value={value.targetRemindAfter} onChange={(targetRemindAfter) => set({ targetRemindAfter })} error={errors.targetRemindAfter} type="number" disabled={!value.targetReminders} />
            </Row>
            <FormHelperText>Once a day on the Employee portal and by email, until the report is in. A target without a due day is due when its month ends.</FormHelperText>
          </Stack>
        </Card>

        <Card title="Pay calendar">
          <Stack spacing={1.5}>
            <Row>
              <Choice label="Salary is paid" value={value.payTiming} onChange={(payTiming) => set({ payTiming })} options={options(PAY_TIMING)} error={errors.payTiming} />
              <Field label="Pay day" value={value.payDay} onChange={(payDay) => set({ payDay })} error={errors.payDay} type="number" help="Day of the month; a short month pays on its last day." />
            </Row>
            <Field label="Draft the run (days before)" value={value.draftLeadDays} onChange={(draftLeadDays) => set({ draftLeadDays })} error={errors.draftLeadDays} type="number" />
            <Box>
              <FormControlLabel label="Prepare the run automatically" control={<Checkbox checked={value.autoDraft} onChange={(e) => set({ autoDraft: e.target.checked })} />} />
              <FormHelperText>On that day a draft is made for you. HR still checks and approves it; a draft you delete is not made again.</FormHelperText>
            </Box>
          </Stack>
        </Card>

        <Card title="Salary template" action={
          <Button size="small" color="inherit" disabled={value.salaryTemplate.length >= S.templateMax}
            onClick={() => set({ salaryTemplate: [...value.salaryTemplate, { label: '', kind: 'earning', calc: 'fixed', amount: '', targetLinked: false }] })}>Add template line</Button>
        }>
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">The pay lines offered when a salary is set. The first line is the basic. Percentages and the balance are worked out from the annual CTC; fixed amounts are optional.</Typography>
            {value.salaryTemplate.length === 0 && <Typography color="text.secondary">No template lines.</Typography>}
            {value.salaryTemplate.map((row, i) => (
              <Box key={i} sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: '2fr 1.4fr 1.4fr 1fr auto auto' }, gap: 1, alignItems: 'start' }}>
                <Field label={`Line ${i + 1} name`} value={row.label} onChange={(l) => setRow(i, { label: l })} error={errors[`salaryTemplate.${i}.label`]} maxLength={S.templateLabelMax} />
                <Choice label="Kind" value={row.kind} onChange={(kind) => setRow(i, { kind: kind as TemplateRow['kind'], targetLinked: kind === 'earning' && row.targetLinked })} options={options(LINE_KIND)} />
                <Choice label="Worked out as" value={row.calc} onChange={(calc) => setRow(i, { calc: calc as Calc, amount: calc === 'balance' ? '' : row.amount })} options={options(CALC)} />
                <Field label={row.calc.startsWith('percent') ? 'Percent' : 'Amount'} value={row.amount} onChange={(amount) => setRow(i, { amount })} error={errors[`salaryTemplate.${i}.amount`]}
                  type="number" disabled={row.calc === 'balance'} />
                <FormControlLabel label="Linked to targets" control={<Checkbox checked={row.targetLinked} disabled={row.kind !== 'earning'} onChange={(e) => setRow(i, { targetLinked: e.target.checked })} />} />
                <IconButton aria-label={`Remove template line ${i + 1}`} onClick={() => set({ salaryTemplate: value.salaryTemplate.filter((_, j) => j !== i) })}>×</IconButton>
              </Box>
            ))}
            {errors.salaryTemplate && <FormHelperText error>{errors.salaryTemplate}</FormHelperText>}
          </Stack>
        </Card>

        {message && <Alert severity={message.ok ? 'success' : 'error'}>{message.text}</Alert>}
        <Box><Button type="submit" variant="contained" color="inherit" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</Button></Box>
      </Stack>
    </Box>
  );
}

/** A list of short names (departments, locations): type and press Enter or Add; click × to remove. */
function TagList({ label, values, onChange, error }: Readonly<{ label: string; values: string[]; onChange: (v: string[]) => void; error?: string }>) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (!v) return;
    if (!values.includes(v)) onChange([...values, v]);
    setDraft('');
  };
  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'start' }}>
        <TextField size="small" fullWidth label={`Add to ${label.toLowerCase()}`} value={draft} onChange={(e) => setDraft(e.target.value)} error={!!error} helperText={error}
          slotProps={{ htmlInput: { maxLength: S.listItemMax } }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <Button color="inherit" onClick={add} aria-label={`Add ${label}`}>Add</Button>
      </Stack>
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75, mt: 1 }} aria-label={label}>
        {values.length === 0 && <Typography variant="body2" color="text.secondary">No {label.toLowerCase()} yet.</Typography>}
        {values.map((v) => <Chip key={v} label={v} size="small" onDelete={() => onChange(values.filter((x) => x !== v))} />)}
      </Stack>
    </Box>
  );
}
