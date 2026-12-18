/** Leave balances per type: granted, carried in, adjusted by HR, taken, waiting and available. */
import { ScrollBox } from '@dashapp/platform-ui';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import type { Balance } from '../api.ts';

const days = (n: number | null) => (n === null ? '—' : String(n));

export function BalanceTable({ balances, empty = 'No leave types to show.' }: Readonly<{ balances: Balance[]; empty?: string }>) {
  if (balances.length === 0) return <Typography variant="body2" color="text.secondary">{empty}</Typography>;
  return (
    <ScrollBox label="Leave balances">
      <Table size="small" aria-label="Leave balances">
        <TableHead>
          <TableRow>
            {['Leave type', 'Granted', 'Carried in', 'Adjusted', 'Taken', 'Waiting', 'Available'].map((h) => <TableCell key={h}>{h}</TableCell>)}
          </TableRow>
        </TableHead>
        <TableBody>
          {balances.map((b) => (
            <TableRow key={b.code}>
              <TableCell>{b.name}{b.paid ? '' : ' (unpaid)'}</TableCell>
              <TableCell>{days(b.granted)}</TableCell>
              <TableCell>{days(b.carried)}</TableCell>
              <TableCell>{days(b.adjusted)}</TableCell>
              <TableCell>{days(b.taken)}</TableCell>
              <TableCell>{days(b.pending)}</TableCell>
              <TableCell sx={{ fontWeight: 600 }}>{days(b.available)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollBox>
  );
}
