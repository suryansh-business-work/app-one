/** Every team of the org chart in one table: its seats and what they cost a month. */
import { OpenRow, ScrollBox, StatusChip, formatMoney, useApi } from '@dashapp/platform-ui';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { hrApi, type TeamRow } from '../api.ts';
import { Loaded } from '../common.tsx';

const NUMBERS = ['Seats', 'Filled', 'Open', 'Optional', 'Monthly cost', 'When open seats fill'];

export function Teams({ org, onOpen }: Readonly<{ org: string; onOpen: (id: string) => void }>) {
  const state = useApi<{ teams: TeamRow[] }>(hrApi(org, 'org/teams'));
  return (
    <Loaded state={state}>
      {({ teams }) => {
        const sum = (of: (t: TeamRow) => number) => teams.reduce((total, t) => total + of(t), 0);
        const cells = (values: number[], costs: number[]) => [...values, ...costs.map((c) => formatMoney(c))].map((v, i) => <TableCell key={NUMBERS[i]} align="right">{v}</TableCell>);
        return (
          <Paper variant="outlined">
            <ScrollBox label="Teams">
              <Table size="small" aria-label="Teams">
                <TableHead>
                  <TableRow>
                    <TableCell>Team</TableCell>
                    {NUMBERS.map((name) => <TableCell key={name} align="right">{name}</TableCell>)}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {teams.map((t) => (
                    <OpenRow key={t.id} onOpen={() => onOpen(t.id)}>
                      <TableCell>
                        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>{t.name}</Typography>
                          {!t.active && <StatusChip label="Not current" tone="neutral" />}
                        </Stack>
                        {t.description && <Typography variant="caption" color="text.secondary" component="div">{t.description}</Typography>}
                      </TableCell>
                      {cells([t.seats, t.filled, t.open, t.optional], [t.filledCost, t.filledCost + t.openCost])}
                    </OpenRow>
                  ))}
                  <TableRow sx={{ '& td': { fontWeight: 600 } }}>
                    <TableCell>All teams</TableCell>
                    {cells([sum((t) => t.seats), sum((t) => t.filled), sum((t) => t.open), sum((t) => t.optional)], [sum((t) => t.filledCost), sum((t) => t.filledCost + t.openCost)])}
                  </TableRow>
                </TableBody>
              </Table>
            </ScrollBox>
          </Paper>
        );
      }}
    </Loaded>
  );
}
