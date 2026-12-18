/** Small pieces of the payroll pages: a salary's issue chips and a list of amounts with its total. */
import { StatusChip, formatMoney } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { text, type Rec } from '../api.ts';
import { BLOCKING, ISSUE, label, PAYMENT, PAYMENT_TONE } from '../labels.ts';

export const issuesOf = (line: Rec): string[] => (Array.isArray(line.values.issues) ? (line.values.issues as string[]) : []);
/** Salaries that stop approval: a blocking issue on a salary that is not held. */
export const blockingLines = (lines: Rec[]) => lines.filter((l) => l.values.held !== true && issuesOf(l).some((i) => BLOCKING.has(i)));

export const SHOW: Record<string, string> = { issues: 'With an issue', blocking: 'Blocked', held: 'On hold', unpaid: 'Not paid yet' };

/** The salaries that match the search (name, code or department) and the chosen group. */
export function matching(lines: Rec[], q: string, show: string): Rec[] {
  const needle = q.trim().toLowerCase();
  const blocked = new Set(blockingLines(lines));
  return lines.filter((l) =>
    (!needle || [text(l, 'employeeName'), text(l, 'employeeCode'), text(l, 'department')].some((v) => v.toLowerCase().includes(needle)))
    && (show !== 'issues' || issuesOf(l).length > 0) && (show !== 'blocking' || blocked.has(l)) && (show !== 'held' || l.values.held === true)
    && (show !== 'unpaid' || l.values.payStatus !== 'paid'));
}

export function IssueChips({ line }: Readonly<{ line: Rec }>) {
  const issues = issuesOf(line);
  const payment = text(line, 'payStatus');
  if (!issues.length && line.values.held !== true && !payment) return null;
  return (
    <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}>
      {line.values.held === true && <StatusChip label="On hold" tone="warn" />}
      {payment && <StatusChip label={label(PAYMENT, payment)} tone={PAYMENT_TONE[payment]} />}
      {issues.map((i) => <StatusChip key={i} label={label(ISSUE, i)} tone={BLOCKING.has(i) ? 'bad' : 'warn'} />)}
    </Stack>
  );
}

export function Amounts({ title, items, total }: Readonly<{ title: string; items: Array<{ label: string; amount: number; note?: string }>; total?: [string, number] }>) {
  if (!items.length && !total) return null;
  return (
    <Box>
      <Typography variant="subtitle2">{title}</Typography>
      {items.map((i, index) => (
        <Stack key={index} direction="row" sx={{ justifyContent: 'space-between' }}>
          <Typography variant="body2">{i.label}{i.note ? <Typography component="span" variant="caption" color="text.secondary"> · {i.note}</Typography> : null}</Typography>
          <Typography variant="body2">{formatMoney(i.amount)}</Typography>
        </Stack>
      ))}
      {total && (
        <Stack direction="row" sx={{ justifyContent: 'space-between', fontWeight: 600 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{total[0]}</Typography>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{formatMoney(total[1])}</Typography>
        </Stack>
      )}
    </Box>
  );
}

