/** Pieces every Employee page shares: loading and error states, the "no record yet" state, labels and balances. */
import { ScrollBox, StatusChip, type Tone } from '@dashapp/platform-ui';
import Paper from '@mui/material/Paper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import type { Balance } from './api.ts';

// Loading, error and empty states are the shared kit's; re-exported so the pages keep importing them from here.
import { Empty, Loading, Problem } from '@dashapp/platform-ui';

export { Empty, Loading, Problem };

/** Shown until HR has put the signed-in person on record. */
export function NoRecord() {
  return (
    <Paper variant="outlined" sx={{ p: 3, textAlign: 'center' }}>
      <Typography variant="h2" component="h2" gutterBottom>HR has not added your record yet</Typography>
      <Typography variant="body2" color="text.secondary">
        Once HR adds you as an employee, your job details, leave, payslips and bank account appear here.
      </Typography>
    </Paper>
  );
}

export const HALF_DAYS: Record<string, string> = { 'first-half': 'First half', 'second-half': 'Second half' };

const STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Pending', tone: 'warn' },
  approved: { label: 'Approved', tone: 'good' },
  rejected: { label: 'Declined', tone: 'bad' },
  declined: { label: 'Declined', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral' },
  submitted: { label: 'Submitted', tone: 'info' },
  paid: { label: 'Paid', tone: 'good' },
  waiting: { label: 'To be paid', tone: 'neutral' },
  held: { label: 'On hold', tone: 'warn' },
  processing: { label: 'Being paid', tone: 'info' },
  failed: { label: 'Payment failed', tone: 'bad' },
  assigned: { label: 'Assigned', tone: 'warn' },
  reviewed: { label: 'Reviewed', tone: 'good' },
  missed: { label: 'Missed', tone: 'bad' },
};

export function Status({ value, rejected = 'Declined' }: Readonly<{ value: unknown; rejected?: string }>) {
  const s = typeof value === 'string' ? STATUS[value] : undefined;
  if (!s) return <StatusChip label={typeof value === 'string' ? value : '—'} />;
  return <StatusChip label={value === 'rejected' ? rejected : s.label} tone={s.tone} />;
}

/** "1.5 days", "1 day". */
export const daysText = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : `${n} ${n === 1 ? 'day' : 'days'}`);

/** Leave balances for the year: available (or "Unpaid"), granted, carried, adjusted, taken, pending. */
export function BalanceTable({ balances }: Readonly<{ balances: Balance[] }>) {
  if (balances.length === 0) return <Empty>HR has not set up leave types yet.</Empty>;
  return (
    <ScrollBox label="Leave balances">
      <Table size="small" aria-label="Leave balances">
        <TableHead>
          <TableRow>
            <TableCell>Leave type</TableCell>
            <TableCell align="right">Available</TableCell>
            <TableCell align="right">Granted</TableCell>
            <TableCell align="right">Carried over</TableCell>
            <TableCell align="right">Adjusted</TableCell>
            <TableCell align="right">Taken</TableCell>
            <TableCell align="right">Waiting</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {balances.map((b) => (
            <TableRow key={b.code}>
              <TableCell>{b.name}</TableCell>
              <TableCell align="right">{b.available === null ? 'Unpaid' : b.available}</TableCell>
              <TableCell align="right">{b.granted}</TableCell>
              <TableCell align="right">{b.carried}</TableCell>
              <TableCell align="right">{b.adjusted}</TableCell>
              <TableCell align="right">{b.taken}</TableCell>
              <TableCell align="right">{b.pending}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollBox>
  );
}
