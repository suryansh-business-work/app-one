/** Campaigns side by side: the same figures for two to five of them, with the best one marked. */
import { Card, formatMoney, formatValue, listQuery, moduleApi, ScrollBox, useApi, usePortal, withQuery } from '@dashapp/platform-ui';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { str, type Page } from '../api.ts';
import { Empty, Loading, Problem, Status } from '../common.tsx';
import { comparePath, sends, type Compared, type Comparison } from './api.ts';
import { channelName, percent } from './parts.tsx';

type Pick = { id: string; name: string };
/** The rows: a count, or a rate that can be the best one. */
const ROWS: Array<[string, (c: Compared) => string, string?]> = [
  ['Channel', (c) => channelName(c.channel)],
  ['People reached', (c) => formatValue(c.reached, 'number')],
  ['Delivered', (c) => percent(c.deliveredRate), 'deliveredRate'],
  ['Opened', (c) => percent(c.openRate), 'openRate'],
  ['Clicked', (c) => percent(c.clickRate), 'clickRate'],
  ['Results', (c) => `${formatValue(c.converted, 'number')} (${percent(c.conversionRate)})`, 'conversionRate'],
  ['Revenue', (c) => formatMoney(c.revenue), 'revenue'],
  ['Unsubscribed', (c) => percent(c.unsubscribeRate), 'unsubscribeRate'],
  ['Failed', (c) => percent(c.failedRate), 'failedRate'],
];

export function Compare({ onOpen }: Readonly<{ onOpen: (id: string) => void }>) {
  const { org } = usePortal();
  const all = useApi<Page>(withQuery(moduleApi(org.slug, 'campaigns'), listQuery({ pageSize: 100, sort: { field: 'createdAt', dir: 'desc' } })));
  const [picked, setPicked] = useState<Pick[]>([]);
  const ready = picked.length >= 2;
  const answer = useApi<Comparison>(ready ? comparePath(org.slug, picked.map((p) => p.id)) : null);
  if (!all.data) return all.error ? <Problem error={all.error} retry={all.reload} /> : <Loading />;
  const options = all.data.items.filter((c) => sends(c.values.channel) && str(c.values.launchedAt)).map<Pick>((c) => ({ id: c.id, name: str(c.values.name) }));
  const d = ready ? answer.data : null;
  return (
    <Stack spacing={2}>
      <Autocomplete<Pick, true>
        multiple
        options={options}
        value={picked}
        onChange={(_, v) => setPicked(v.slice(0, 5))}
        getOptionLabel={(o) => o.name}
        getOptionKey={(o) => o.id}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        renderInput={(p) => <TextField {...p} label="Campaigns to compare" helperText="Two to five that went out." />}
      />
      {!ready && <Empty>{options.length < 2 ? 'Comparing needs two campaigns that went out.' : 'Pick two campaigns to see them side by side.'}</Empty>}
      {ready && answer.error && <Problem error={answer.error} retry={answer.reload} />}
      {ready && !answer.error && !d && <Loading />}
      {d && (
        <Card title="Side by side">
          <ScrollBox label="Campaigns side by side">
            <Table aria-label="Campaigns side by side">
              <TableHead>
                <TableRow>
                  <TableCell>Figure</TableCell>
                  {d.items.map((c) => <TableCell key={c.id}><Button onClick={() => onOpen(c.id)}>{c.name}</Button><Status value={c.status} /></TableCell>)}
                </TableRow>
              </TableHead>
              <TableBody>
                {ROWS.map(([label, text, rate]) => (
                  <TableRow key={label}>
                    <TableCell component="th" scope="row">{label}</TableCell>
                    {d.items.map((c) => {
                      const best = rate !== undefined && d.best[rate] === c.id;
                      return <TableCell key={c.id} sx={{ fontWeight: best ? 700 : undefined }}>{text(c)}{best ? ' (best)' : ''}</TableCell>;
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
        </Card>
      )}
    </Stack>
  );
}
