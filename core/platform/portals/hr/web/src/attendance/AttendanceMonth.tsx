/** Attendance of a month: everyone against every day, with HR's, the employee's and the time tracker's marks, leave, days off and holidays. */
import {
  dates, Empty, FormAutocomplete, FormDate, FormDialog, FormSelect, FormText, formatDate, notifySuccess, paletteOf, rules, ScrollBox, SectionHeader, useApi, useChoices, useParam,
  useSchemaForm, y, type Choices,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrApi, hrPost } from '../api.ts';
import { Choice, Loaded, NoAccess, useHr } from '../common.tsx';

export type DayMark = { id: string; status: string; hours: number | null; from: string };
export type MonthRow = {
  id: string; name: string; email: string; department: string | null; joinDate: string | null; exitDate: string | null;
  marks: Record<string, DayMark>; leave: string[];
};
export type Month = { month: string; from: string; to: string; today: string; weeklyOffs: number[]; holidays: string[]; rows: MonthRow[] };

const FROM: Record<string, string> = { hr: 'marked by HR', employee: 'marked by the employee', tracker: 'from the time tracker' };
/** Days a person is expected: not before joining, not after the last day. */
const employed = (r: MonthRow, day: string) => (!r.joinDate || day >= r.joinDate) && (!r.exitDate || day <= r.exitDate);
const dayOff = (m: Month, day: string) => m.weeklyOffs.includes(dates.weekdayOf(day)) || m.holidays.includes(day);
/** Someone to be marked on `day` who has no mark and no leave. */
const isMissing = (m: Month, r: MonthRow, day: string) => employed(r, day) && !dayOff(m, day) && !r.marks[day] && !r.leave.includes(day);

/** What one day of one person shows: a short sign, and the whole of it in words. */
export function cellOf(m: Month, r: MonthRow, day: string, label: (v: unknown) => string): { sign: string; words: string } {
  const mark = r.marks[day];
  if (mark) {
    const name = label(mark.status);
    const hours = mark.hours === null ? '' : `, ${mark.hours} hours`;
    return { sign: name.slice(0, 1), words: `${name}${hours}, ${FROM[mark.from] ?? mark.from}` };
  }
  if (!employed(r, day)) return { sign: '', words: 'Not here' };
  if (r.leave.includes(day)) return { sign: 'L', words: 'On leave' };
  if (m.holidays.includes(day)) return { sign: 'H', words: 'Holiday' };
  if (dayOff(m, day)) return { sign: '', words: 'Day off' };
  return { sign: day <= m.today ? '–' : '', words: 'No mark' };
}

type Asked = { day: string; employees: string[]; status: string };

function Grid({ month, rows, kinds, onMark }: Readonly<{ month: Month; rows: MonthRow[]; kinds: Choices; onMark: (asked: Asked) => void }>) {
  const days = dates.eachDay(month.from, month.to);
  const passed = days.filter((d) => d <= month.today);
  return (
    <ScrollBox label={`Attendance of ${dates.formatMonth(month.month)}`}>
      <Table
        size="small" aria-label={`Attendance of ${dates.formatMonth(month.month)}`}
        sx={(theme) => ({
          width: 'auto',
          '& td, & th': { px: 0.5, textAlign: 'center' },
          '& th[scope="row"], & thead th:first-of-type': { position: 'sticky', insetInlineStart: 0, zIndex: 1, bgcolor: 'background.paper', textAlign: 'start', minWidth: 140, pe: 1 },
          '& .off': { bgcolor: paletteOf(theme).hover },
          '& button': { font: 'inherit', color: 'inherit', bgcolor: 'transparent', border: 0, borderRadius: 1, minWidth: 28, minHeight: 28, cursor: 'pointer' },
          // A finger needs more room than a mouse.
          '@media (max-width: 599.95px), (pointer: coarse)': { '& button': { minWidth: 44, minHeight: 44 } },
        })}
      >
        <TableHead>
          <TableRow>
            <TableCell component="th" scope="col">Employee</TableCell>
            {days.map((d) => <TableCell key={d} className={dayOff(month, d) ? 'off' : undefined}>{Number(d.slice(8))}</TableCell>)}
            {kinds.options.map((o) => <TableCell key={o.value}>{o.label}</TableCell>)}
            <TableCell>No mark</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell component="th" scope="row">{r.name}</TableCell>
              {days.map((d) => {
                const { sign, words } = cellOf(month, r, d, kinds.label);
                const open = d <= month.today && employed(r, d);
                return (
                  <TableCell key={d} className={dayOff(month, d) ? 'off' : undefined}>
                    {open ? (
                      <button type="button" title={words} aria-label={`${r.name}, ${formatDate(d)}: ${words}`} onClick={() => onMark({ day: d, employees: [r.email], status: r.marks[d]?.status ?? kinds.initial('present') })}>
                        <span aria-hidden="true">{sign}</span>
                      </button>
                    ) : sign}
                  </TableCell>
                );
              })}
              {kinds.options.map((o) => <TableCell key={o.value}>{Object.values(r.marks).filter((k) => k.status === o.value).length}</TableCell>)}
              <TableCell>{passed.filter((d) => isMissing(month, r, d)).length}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollBox>
  );
}

const markSchema = (today: string) => y.object({
  day: rules.day().required('Choose the day.').test('past', 'A day to come cannot be marked yet.', (d) => !d || d <= today),
  status: y.string().required('Choose a mark.'),
  employees: y.array().of(y.string().defined()).min(1, 'Choose at least one person.').max(500).required(),
  note: rules.text(500),
});

type DialogProps = Readonly<{ org: string; month: Month; asked: Asked; kinds: Choices; onClose: () => void; onDone: (marked: number) => void }>;

function MarkDialog({ org, month, asked, kinds, onClose, onDone }: DialogProps) {
  const form = useSchemaForm(markSchema(month.today), {
    defaultValues: { ...asked, note: '' },
    onSubmit: async (values) => {
      const { marked } = await hrPost<{ marked: number }>(org, 'attendance', { ...values, note: values.note || null });
      onDone(marked);
    },
  });
  const day = form.watch('day');
  const missing = month.rows.filter((r) => isMissing(month, r, day)).map((r) => r.email);
  return (
    <FormDialog title="Mark attendance" description="HR’s mark counts: the employee and the time tracker cannot change it." submitLabel="Save mark" busyLabel="Saving…" form={form} onClose={onClose}>
      <FormDate name="day" label="Day" required />
      <FormSelect name="status" label="Mark" required options={kinds.offered(asked.status)} />
      <FormAutocomplete name="employees" label="People" required multiple options={month.rows.map((r) => ({ value: r.email, label: r.name }))} />
      {missing.length > 0 && day >= month.from && day <= month.to && (
        <div>
          <Button size="small" color="inherit" variant="outlined" onClick={() => form.setValue('employees', missing, { shouldValidate: true, shouldDirty: true })}>
            {`Choose all ${missing.length} without a mark`}
          </Button>
        </div>
      )}
      <FormText name="note" label="Note" multiline minRows={2} />
    </FormDialog>
  );
}

export function AttendanceMonth({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const kinds = useChoices('attendance', 'status');
  const [asked, setMonth] = useParam('month');
  const month = asked && dates.parseMonth(asked) ? asked : dates.monthOf(dates.todayKey());
  const state = useApi<Month>(canAct ? `${hrApi(org, 'attendance')}?month=${month}` : null);
  const [department, setDepartment] = useState('');
  const [marking, setMarking] = useState<Asked | null>(null);
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  // While another month loads, the last one is not shown under its name.
  const shown = { ...state, data: state.data?.month === month ? state.data : null };
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="Who was here each day. Click a day to mark it; HR’s mark wins over the employee’s and the time tracker’s."
        actions={<Button variant="contained" color="inherit" disabled={!shown.data} onClick={() => setMarking({ day: shown.data!.today, employees: [], status: kinds.initial('present') })}>Mark attendance</Button>}
      />
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <Button color="inherit" variant="outlined" onClick={() => setMonth(dates.shiftMonth(month, -1))}>Previous month</Button>
        <Typography variant="h2" component="h2" aria-live="polite">{dates.formatMonth(month)}</Typography>
        <Button color="inherit" variant="outlined" onClick={() => setMonth(dates.shiftMonth(month, 1))}>Next month</Button>
      </Stack>
      <Loaded state={shown}>
        {(m) => {
          const departments = [...new Set(m.rows.map((r) => r.department).filter((d): d is string => !!d))].sort((a, b) => a.localeCompare(b));
          const rows = m.rows.filter((r) => !department || r.department === department);
          return (
            <Stack spacing={1.5}>
              {departments.length > 1 && (
                <Stack sx={{ maxWidth: 280 }}>
                  <Choice label="Department" value={department} onChange={setDepartment} options={departments.map((d) => [d, d])} allowEmpty="All departments" />
                </Stack>
              )}
              {rows.length === 0 ? <Empty>Nobody worked here in this month.</Empty> : <Grid month={m} rows={rows} kinds={kinds} onMark={setMarking} />}
              <Typography variant="caption" color="text.secondary">A letter is the mark’s first letter. L: on leave. H: holiday. –: no mark yet. Shaded days are days off.</Typography>
            </Stack>
          );
        }}
      </Loaded>
      {marking && shown.data && (
        <MarkDialog
          org={org} month={shown.data} asked={marking} kinds={kinds} onClose={() => setMarking(null)}
          onDone={(n) => { setMarking(null); notifySuccess(`${n} ${n === 1 ? 'person' : 'people'} marked.`); state.reload(); }}
        />
      )}
    </Stack>
  );
}
