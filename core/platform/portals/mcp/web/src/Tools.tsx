/** Every tool the portals offer to AI apps: what it does, what it needs, and whether it reads, changes or asks first. */
import { Card, Empty, KeyValues, Loading, Problem, ScrollBox, SectionHeader, StatusChip, t, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TablePagination from '@mui/material/TablePagination';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import { api, type Rules, type Tool, type ToolList } from './api.ts';
import { CopyText, KindChip } from './parts.tsx';
import { exampleCall, paramsOf } from './schema.ts';

/** The tools every portal has are listed once, under this id. */
const EVERY = '*';
const SIZE = 25;

type Row = { key: string; portal: string; place: string; tool: Tool; off: boolean };

export function rowsOf(list: ToolList, blocked: readonly string[]): Row[] {
  const row = (portal: string, place: string) => (tool: Tool): Row => ({
    key: `${portal}.${tool.name}`, portal, place, tool, off: blocked.includes(`${portal}.${tool.name}`) || blocked.includes(`${EVERY}.${tool.name}`),
  });
  return [...list.common.map(row(EVERY, t('Every portal'))), ...list.portals.flatMap((p) => p.tools.map(row(p.id, p.name)))];
}

function ToolDialog({ row, onClose }: Readonly<{ row: Row; onClose: () => void }>) {
  const { org } = usePortal();
  const { tool } = row;
  const params = paramsOf(tool);
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="tool-title">
      <DialogTitle id="tool-title" sx={{ fontFamily: 'monospace' }}>{tool.name}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>{tool.description}</Typography>
          <KeyValues items={[
            [t('Portal'), row.place],
            [t('What it does'), <KindChip key="kind" kind={tool.kind} />],
            [t('Who may use it'), tool.managers ? t('Owners and admins') : t('Everybody in the portal')],
            [t('Now'), row.off ? t('Switched off by {{org}}', { org: org.name }) : t('On')],
          ]} />
          <Card title={t('What it needs')}>
            {params.length === 0 ? <Empty>{t('Nothing.')}</Empty> : (
              <ScrollBox label={t('What it needs')}>
                <Table size="small" aria-label={t('What it needs')}>
                  <TableHead>
                    <TableRow><TableCell>{t('Name')}</TableCell><TableCell>{t('Value')}</TableCell><TableCell>{t('About')}</TableCell></TableRow>
                  </TableHead>
                  <TableBody>
                    {params.map((p) => (
                      <TableRow key={p.name}>
                        <TableCell sx={{ verticalAlign: 'top' }}>
                          <Box component="span" sx={{ fontFamily: 'monospace' }}>{p.name}</Box>
                          {p.required && <Typography variant="caption" color="text.secondary" component="div">{t('Needed')}</Typography>}
                        </TableCell>
                        <TableCell sx={{ verticalAlign: 'top' }}>{p.type}</TableCell>
                        <TableCell>{p.description}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollBox>
            )}
          </Card>
          <Box>
            <Typography variant="caption" color="text.secondary">{t('A call to try with your own token (the parts in < > are yours to fill in)')}</Typography>
            <CopyText label={t('Example call')} text={exampleCall(tool, org.slug)} />
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions><Button variant="contained" color="inherit" onClick={onClose}>{t('Close')}</Button></DialogActions>
    </Dialog>
  );
}

export function Tools({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const list = useApi<ToolList>(api(org.slug, 'tools'));
  const blocked = useApi<Rules>(api(org.slug, 'settings')).data?.blockedTools;
  const [q, setQ] = useState('');
  const [portal, setPortal] = useState('');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<Row | null>(null);
  const rows = useMemo(() => (list.data ? rowsOf(list.data, blocked ?? []) : []), [list.data, blocked]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = rows.filter((r) => {
    const text = `${r.tool.name} ${r.tool.name.replaceAll('_', ' ')} ${r.tool.description} ${r.place}`.toLowerCase();
    return (!portal || r.portal === portal) && (!kind || r.tool.kind === kind) && words.every((w) => text.includes(w));
  });
  const filter = (change: () => void) => { change(); setPage(0); };
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={t('What AI apps can do in your portals. An app only gets the tools of the portal it is connected to.')} />
      {list.loading && !list.data && <Loading />}
      {list.error && <Problem error={list.error} retry={list.reload} />}
      {list.data && rows.length === 0 && <Empty>{t('No portal has told its tools yet. They appear a few minutes after the portals start.')}</Empty>}
      {list.data && rows.length > 0 && (
        <>
          <Stack direction="row" sx={{ gap: 1.5, flexWrap: 'wrap' }}>
            <TextField size="small" label={t('Search')} value={q} onChange={(e) => filter(() => setQ(e.target.value))} placeholder={t('Name or what it does')} sx={{ minWidth: 240 }} />
            <TextField select size="small" label={t('Portal')} value={portal} onChange={(e) => filter(() => setPortal(e.target.value))} sx={{ minWidth: 160 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
              <MenuItem value="">{t('All')}</MenuItem>
              <MenuItem value={EVERY}>{t('Every portal')}</MenuItem>
              {list.data.portals.map((p) => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}
            </TextField>
            <TextField select size="small" label={t('What it does')} value={kind} onChange={(e) => filter(() => setKind(e.target.value))} sx={{ minWidth: 160 }} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
              <MenuItem value="">{t('All')}</MenuItem>
              <MenuItem value="read">{t('Reads')}</MenuItem>
              <MenuItem value="write">{t('Changes data')}</MenuItem>
              <MenuItem value="confirm">{t('Asks you first')}</MenuItem>
            </TextField>
          </Stack>
          {found.length === 0 ? <Empty>{t('Nothing matches.')}</Empty> : (
            <Box sx={{ overflowX: 'auto' }}>
              <ScrollBox label={t('Tools')}>
                <Table size="small" aria-label={t('Tools')}>
                  <TableHead>
                    <TableRow><TableCell>{t('Tool')}</TableCell><TableCell>{t('Portal')}</TableCell><TableCell>{t('What it does')}</TableCell><TableCell>{t('Who')}</TableCell></TableRow>
                  </TableHead>
                  <TableBody>
                    {found.slice(page * SIZE, (page + 1) * SIZE).map((r) => (
                      <TableRow key={r.key}>
                        <TableCell>
                          <Link component="button" type="button" onClick={() => setOpen(r)} sx={{ fontFamily: 'monospace', textAlign: 'left' }}>{r.tool.name}</Link>
                          <Typography variant="caption" color="text.secondary" component="div">{r.tool.description.split('\n')[0]}</Typography>
                        </TableCell>
                        <TableCell>{r.place}</TableCell>
                        <TableCell><Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap' }}><KindChip kind={r.tool.kind} />{r.off && <StatusChip label={t('Switched off')} />}</Stack></TableCell>
                        <TableCell>{r.tool.managers ? t('Owners and admins') : t('Everybody')}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollBox>
              <TablePagination component="div" count={found.length} page={page} rowsPerPage={SIZE} rowsPerPageOptions={[SIZE]} onPageChange={(_, next) => setPage(next)} />
            </Box>
          )}
        </>
      )}
      {open && <ToolDialog row={open} onClose={() => setOpen(null)} />}
    </Stack>
  );
}
