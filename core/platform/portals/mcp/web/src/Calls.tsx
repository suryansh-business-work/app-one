/** The log of calls: who used which app and tool, when, how long it took and whether it worked. Never what was read or written. */
import { Empty, KeyValues, Loading, Problem, ScrollBox, SectionHeader, StatusChip, t, useApi, useDebounced, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TablePagination from '@mui/material/TablePagination';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { api, portalName, type Call, type CallPage, type ConnectInfo } from './api.ts';
import { KindChip, took, when } from './parts.tsx';

function Outcome({ ok }: Readonly<{ ok: boolean }>) {
  return ok ? <StatusChip label={t('Worked')} tone="good" /> : <StatusChip label={t('Failed')} tone="bad" />;
}

export function Calls({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [f, setF] = useState({ portal: '', person: '', tool: '', kind: '', result: '' });
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(25);
  const [open, setOpen] = useState<Call | null>(null);
  const person = useDebounced(f.person.trim().toLowerCase());
  const tool = useDebounced(f.tool.trim());
  const list = useApi<CallPage>(api(org.slug, 'calls', { ...f, person, tool, page: page + 1, pageSize: size }));
  const portals = useApi<ConnectInfo>(api(org.slug, 'connect')).data?.portals;
  const set = (change: Partial<typeof f>) => { setF((old) => ({ ...old, ...change })); setPage(0); };
  const items = list.data?.items ?? [];
  const filtered = Object.values(f).some(Boolean);
  const client = (c: Call) => c.client ?? (c.operator ? t('DashApp’s own team') : t('Unknown'));
  const choice = (key: 'portal' | 'kind' | 'result', label: string, options: Array<[string, string]>) => (
    <TextField select size="small" label={label} value={f[key]} onChange={(e) => set({ [key]: e.target.value })} sx={{ minWidth: 140 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
      <MenuItem value="">{t('All')}</MenuItem>
      {options.map(([value, text]) => <MenuItem key={value} value={value}>{text}</MenuItem>)}
    </TextField>
  );
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description={list.data?.all === false ? t('Every time an AI app used a portal as you.') : t('Every time an AI app used a portal of {{org}}. The data it read or wrote is not kept here.', { org: org.name })}
      />
      <Stack direction="row" sx={{ gap: 1.5, flexWrap: 'wrap' }}>
        {choice('portal', t('Portal'), (portals ?? []).map((p) => [p.id, p.name]))}
        {list.data?.all && <TextField size="small" label={t('Person’s email')} value={f.person} onChange={(e) => set({ person: e.target.value })} />}
        <TextField size="small" label={t('Tool')} value={f.tool} onChange={(e) => set({ tool: e.target.value })} placeholder="list_records" />
        {choice('kind', t('What it does'), [['read', t('Reads')], ['write', t('Changes data')], ['confirm', t('Asks you first')]])}
        {choice('result', t('Result'), [['ok', t('Worked')], ['failed', t('Failed')]])}
      </Stack>
      {list.loading && !list.data && <Loading />}
      {list.error && <Problem error={list.error} retry={list.reload} />}
      {list.data && items.length === 0 && <Empty>{filtered ? t('Nothing matches.') : t('No calls yet.')}</Empty>}
      {list.data && items.length > 0 && (
        <Box sx={{ overflowX: 'auto' }}>
          <ScrollBox label={t('Calls')}>
            <Table size="small" aria-label={t('Calls')}>
              <TableHead>
                <TableRow>
                  <TableCell>{t('When')}</TableCell>
                  {list.data.all && <TableCell>{t('Person')}</TableCell>}
                  <TableCell>{t('AI app')}</TableCell>
                  <TableCell>{t('Portal')}</TableCell>
                  <TableCell>{t('Tool')}</TableCell>
                  <TableCell>{t('Result')}</TableCell>
                  <TableCell align="right">{t('Took')}</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{when(c.at)}</TableCell>
                    {list.data!.all && <TableCell>{c.person}</TableCell>}
                    <TableCell>{client(c)}</TableCell>
                    <TableCell>{portalName(portals, c.portal)}</TableCell>
                    <TableCell sx={{ fontFamily: 'monospace' }}>{c.tool}</TableCell>
                    <TableCell><Outcome ok={c.ok} /></TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{took(c.ms)}</TableCell>
                    <TableCell align="right"><Button size="small" color="inherit" aria-label={t('Details of {{name}}', { name: c.tool })} onClick={() => setOpen(c)}>{t('Details')}</Button></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
          <TablePagination component="div" count={list.data.total} page={page} rowsPerPage={size} rowsPerPageOptions={[10, 25, 50, 100]} onPageChange={(_, next) => setPage(next)} onRowsPerPageChange={(e) => { setSize(Number(e.target.value)); setPage(0); }} />
        </Box>
      )}
      {list.data && <Empty>{t('Calls are kept for {{days}} days.', { days: list.data.keptDays })}</Empty>}
      {open && (
        <Dialog open onClose={() => setOpen(null)} fullWidth maxWidth="sm" aria-labelledby="call-title">
          <DialogTitle id="call-title" sx={{ fontFamily: 'monospace' }}>{open.tool}</DialogTitle>
          <DialogContent dividers>
            <KeyValues items={[
              [t('When'), when(open.at)],
              [t('Person'), open.person],
              [t('AI app'), client(open)],
              [t('Portal'), portalName(portals, open.portal)],
              [t('Records of'), open.module],
              [t('What it does'), <KindChip key="kind" kind={open.kind} />],
              [t('Result'), <Outcome key="ok" ok={open.ok} />],
              [t('Took'), took(open.ms)],
              [t('Reason the app gave'), open.reason],
              [t('What went wrong'), open.error],
            ]} />
          </DialogContent>
          <DialogActions><Button variant="contained" color="inherit" onClick={() => setOpen(null)}>{t('Close')}</Button></DialogActions>
        </Dialog>
      )}
    </Stack>
  );
}
