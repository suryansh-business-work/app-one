/** Audit (owners and admins): who did what with Intel, and whether a line was touched since it was written. */
import { canManage, Empty, Loading, Problem, SectionHeader, useApi, useDebounced, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TableCell from '@mui/material/TableCell';
import TablePagination from '@mui/material/TablePagination';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { auditPath, checkAudit, type AuditCheck, type AuditPage } from './api.ts';
import { count, ListTable, SelectField, useAct, when } from './common.tsx';

const ACTIONS: Record<string, string> = {
  asked: 'Asked a question',
  'chat-deleted': 'Deleted a chat',
  'note-created': 'Wrote a note',
  'note-changed': 'Changed a note',
  'note-deleted': 'Moved a note to the trash',
  'note-restored': 'Restored a note',
  suggested: 'Suggested a note',
  'suggestion-approved': 'Approved a suggestion',
  'suggestion-declined': 'Declined a suggestion',
  'suggestion-withdrawn': 'Withdrew a suggestion',
  settings: 'Changed the settings',
  'source-on': 'Switched a source on',
  'source-off': 'Switched a source off',
  'asked-portals': 'Asked the portals for older records',
  rebuilt: 'Started writing the index again',
  'ai-checked': 'Checked the AI connection',
};
const CHOICES = Object.entries(ACTIONS).map(([value, label]) => ({ value, label }));

function Lines({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [action, setAction] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [checked, setChecked] = useState<AuditCheck | null>(null);
  const { busy, act } = useAct();
  const { data, error, loading, reload } = useApi<AuditPage>(auditPath(org.slug, { action, q: useDebounced(q, 300), page: page ? String(page) : '' }));
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="Who did what with Intel. The words of questions and the titles of private notes are never in it."
        actions={<Button variant="outlined" color="inherit" disabled={busy} onClick={() => void act(async () => setChecked(await checkAudit(org.slug)))}>Check every line</Button>}
      />
      {checked && (
        <Alert severity={checked.ok ? 'success' : 'error'} onClose={() => setChecked(null)}>
          {checked.ok
            ? `${count(checked.lines, 'line is', 'lines are')} as written, and none is missing.`
            : `Line ${checked.brokenAt} was changed or taken out after it was written. The ${count(checked.lines, 'line', 'lines')} before it are as written.`}
        </Alert>
      )}
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
        <TextField size="small" type="search" label="Person or words" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        <SelectField label="What" all="Everything" width={220} value={action} onChange={(v) => { setAction(v); setPage(0); }} options={CHOICES} />
      </Stack>
      {error && <Problem error={error} retry={reload} />}
      {!data && loading && <Loading />}
      {data?.items.length === 0 && <Empty>{q || action ? 'No line fits.' : 'Nothing yet.'}</Empty>}
      {data && data.items.length > 0 && (
        <ListTable
          label="Audit" head={['When', 'Who', 'What', 'About']}
          footer={<TablePagination component="div" count={data.total} page={data.page} rowsPerPage={data.pageSize} rowsPerPageOptions={[data.pageSize]} onPageChange={(_, next) => setPage(next)} />}
        >
          {data.items.map((l) => (
            <TableRow key={l.seq} hover>
              <TableCell>{when(l.at)}</TableCell>
              <TableCell>{l.by}</TableCell>
              <TableCell>{ACTIONS[l.action] ?? l.action}</TableCell>
              <TableCell sx={{ overflowWrap: 'anywhere' }}>{l.detail || '—'}</TableCell>
            </TableRow>
          ))}
        </ListTable>
      )}
    </Stack>
  );
}

export function Audit({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  if (canManage(session, org)) return <Lines title={title} />;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} />
      <Alert severity="info">Only owners and admins of your organization see the audit.</Alert>
    </Stack>
  );
}
