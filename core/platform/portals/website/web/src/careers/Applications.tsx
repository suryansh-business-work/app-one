/** Job applications: the list by role and status, and one application with its resume and a status to move it on. */
import { fileUrl, FormDialog, KeyValues, SectionHeader, StatusChip, useApi, type FileValue, type Tone } from '@dashapp/platform-ui';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { listPath, txt, updateRecord, type Page, type Rec } from '../api.ts';
import { Choice, day, Loaded, useParam, useSite } from '../common.tsx';

export const APPLICATION_STATUS: ReadonlyArray<readonly [string, string]> = [['new', 'New'], ['shortlisted', 'Shortlisted'], ['rejected', 'Rejected'], ['hired', 'Hired']];
const TONES: Record<string, Tone> = { new: 'info', shortlisted: 'warn', rejected: 'bad', hired: 'good' };
const statusLabel = (s: string) => APPLICATION_STATUS.find(([k]) => k === s)?.[1] ?? s;

export function Applications({ title }: Readonly<{ title: string }>) {
  const { org } = useSite();
  const [status, setStatus] = useState('');
  const [open, setOpen] = useParam('application');
  const state = useApi<Page<Rec>>(listPath(org, 'applications', status ? { status } : {}));

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Applications from the careers page. Each new one is also sent to HR's candidates."
        actions={<div style={{ minWidth: 180 }}><Choice label="Status" value={status} onChange={setStatus} options={APPLICATION_STATUS} allowEmpty="All" /></div>}
      />
      <Loaded state={state}>
        {(data) => {
          const current = open ? data.items.find((a) => a.id === open) : undefined;
          return (
            <>
              {data.items.length === 0 ? (
                <Paper variant="outlined" sx={{ p: 3, textAlign: 'center' }}><Typography color="text.secondary">{status ? 'No applications with this status.' : 'No applications yet.'}</Typography></Paper>
              ) : (
                <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
                  <Table size="small">
                    <TableHead><TableRow><TableCell>Applicant</TableCell><TableCell>Role</TableCell><TableCell>Received</TableCell><TableCell>Status</TableCell></TableRow></TableHead>
                    <TableBody>
                      {data.items.map((a) => (
                        <TableRow key={a.id} hover sx={{ cursor: 'pointer' }} onClick={() => setOpen(a.id)}>
                          <TableCell><Typography variant="body2" sx={{ fontWeight: 600 }}>{txt(a, 'name')}</Typography><Typography variant="caption" color="text.secondary">{txt(a, 'email')}</Typography></TableCell>
                          <TableCell>{a.refs?.job?.title ?? txt(a, 'role')}</TableCell>
                          <TableCell>{day(a.createdAt)}</TableCell>
                          <TableCell><StatusChip label={statusLabel(txt(a, 'status'))} tone={TONES[txt(a, 'status')] ?? 'neutral'} /></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Paper>
              )}
              {current && <ApplicationDialog application={current} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); state.reload(); }} />}
            </>
          );
        }}
      </Loaded>
    </Stack>
  );
}

function ApplicationDialog({ application: a, onClose, onSaved }: Readonly<{ application: Rec; onClose: () => void; onSaved: () => void }>) {
  const { org } = useSite();
  const [status, setStatus] = useState(txt(a, 'status') || 'new');
  const file = a.values.resume as FileValue | null | undefined;
  const link = (href: string, label: string) => (href ? <Link href={href} target="_blank" rel="noopener noreferrer">{label}</Link> : '—');
  return (
    <FormDialog title={txt(a, 'name')} description={`Applied for ${a.refs?.job?.title ?? txt(a, 'role')} on ${day(a.createdAt)}`} submitLabel="Save status" onClose={onClose}
      disabled={status === txt(a, 'status')}
      onSubmit={async () => { await updateRecord(org, 'applications', a, { status }); onSaved(); }}>
      <KeyValues items={[
        ['Email', link(`mailto:${txt(a, 'email')}`, txt(a, 'email'))],
        ['Phone', txt(a, 'phone') || '—'],
        ['Resume', file?.id ? link(fileUrl(org, file.id), file.name) : link(txt(a, 'resumeUrl'), 'Open the resume')],
        ['Portfolio', link(txt(a, 'portfolioUrl'), 'Open the portfolio')],
      ]} />
      {txt(a, 'coverNote') && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{txt(a, 'coverNote')}</Typography>}
      <Choice label="Status" value={status} onChange={setStatus} options={APPLICATION_STATUS} />
    </FormDialog>
  );
}
