/** What Intel knows: every record in the index the person may see, by portal and kind, with the text answers may quote. */
import { Empty, Loading, Problem, ScrollBox, SectionHeader, StatusChip, useApi, useDebounced, usePortal } from '@dashapp/platform-ui';
import FormControlLabel from '@mui/material/FormControlLabel';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TablePagination from '@mui/material/TablePagination';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { recordsPath, sourcesPath, type RecordAt, type RecordPage, type SourceList } from './api.ts';
import { RecordDrawer, SelectField, useParam, when } from './common.tsx';

export function Records({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [portal, setPortal] = useParam('portal');
  const [module, setModule] = useState('');
  const [q, setQ] = useState('');
  const [flagged, setFlagged] = useParam('flagged');
  const [page, setPage] = useState(0);
  const [record, setRecord] = useState<RecordAt | null>(null);
  const sources = useApi<SourceList>(sourcesPath(org.slug));
  const rows = useApi<RecordPage>(recordsPath(org.slug, { portal, module, q: useDebounced(q, 300), flagged, page: page ? String(page) : '' }));
  const { data } = rows;
  const list = (sources.data?.sources ?? []).filter((s) => s.on);
  const modules = list.find((s) => s.id === portal)?.modules ?? [];
  const from0 = <T,>(set: (value: T) => void) => (value: T) => { set(value); setPage(0); };
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The records in the search index that you may open, as answers may quote them. Private fields and passwords are never in it." />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
        <TextField size="small" type="search" label="Words in the title" value={q} onChange={(e) => from0(setQ)(e.target.value)} />
        <SelectField
          label="Portal" all="All portals" width={160} value={list.some((s) => s.id === portal) ? portal : ''}
          onChange={(v) => { setPortal(v); setModule(''); setPage(0); }} options={list.map((s) => ({ value: s.id, label: s.name }))}
        />
        {modules.length > 1 && (
          <SelectField label="Kind" all="All kinds" width={160} value={module} onChange={from0(setModule)} options={modules.map((m) => ({ value: m.id, label: `${m.name} (${m.records.toLocaleString()})` }))} />
        )}
        <FormControlLabel control={<Switch checked={flagged !== ''} onChange={(e) => from0(setFlagged)(e.target.checked ? 'true' : '')} />} label="Only suspicious text" />
      </Stack>
      {rows.error && <Problem error={rows.error} retry={rows.reload} />}
      {!data && rows.loading && <Loading />}
      {data?.items.length === 0 && <Empty>{q || portal || flagged ? 'No record fits.' : 'Nothing yet. Records arrive as people work in the portals.'}</Empty>}
      {data && data.items.length > 0 && (
        <TableContainer component={Paper} variant="outlined">
          <ScrollBox label="Records">
            <Table size="small" aria-label="Records">
              <TableHead><TableRow><TableCell>Record</TableCell><TableCell>From</TableCell><TableCell>Last changed</TableCell></TableRow></TableHead>
              <TableBody>
                {data.items.map((r) => (
                  <TableRow key={r.id} hover>
                    <TableCell>
                      <Link component="button" type="button" onClick={() => setRecord(r)} sx={{ textAlign: 'left', mr: 1 }}>{r.title}</Link>
                      {r.flagged && <StatusChip label="Suspicious text" tone="warn" />}
                    </TableCell>
                    <TableCell>{r.portalName} · {r.kind}</TableCell>
                    <TableCell>{when(r.at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
          <TablePagination component="div" count={data.total} page={data.page} rowsPerPage={data.pageSize} rowsPerPageOptions={[data.pageSize]} onPageChange={(_, next) => setPage(next)} />
        </TableContainer>
      )}
      <RecordDrawer at={record} onClose={() => setRecord(null)} />
    </Stack>
  );
}
