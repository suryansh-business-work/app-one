/** Contact submissions: what visitors sent through the site's forms, with attachments and a status to work them. */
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

export const SUBMISSION_STATUS: ReadonlyArray<readonly [string, string]> = [['new', 'New'], ['in-progress', 'In progress'], ['resolved', 'Resolved'], ['archived', 'Archived'], ['spam', 'Spam']];
export const FORM_TYPES: ReadonlyArray<readonly [string, string]> = [['contact', 'Contact'], ['demo', 'Demo request'], ['quote', 'Quote request'], ['newsletter', 'Newsletter'], ['other', 'Other']];
const TONES: Record<string, Tone> = { new: 'info', 'in-progress': 'warn', resolved: 'good', archived: 'neutral', spam: 'bad' };
const name = (options: ReadonlyArray<readonly [string, string]>, v: string) => options.find(([k]) => k === v)?.[1] ?? v;

export function Submissions({ title }: Readonly<{ title: string }>) {
  const { org } = useSite();
  const [status, setStatus] = useState('');
  const [formType, setFormType] = useState('');
  const [open, setOpen] = useParam('submission');
  const filters: Record<string, string> = { ...(status ? { status } : {}), ...(formType ? { formType } : {}) };
  const state = useApi<Page<Rec>>(listPath(org, 'submissions', filters));

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Messages from the website's forms. Contact, demo and quote requests also reach the CRM."
        actions={
          <Stack direction="row" spacing={1} sx={{ minWidth: 360 }}>
            <Choice label="Form" value={formType} onChange={setFormType} options={FORM_TYPES} allowEmpty="All forms" />
            <Choice label="Status" value={status} onChange={setStatus} options={SUBMISSION_STATUS} allowEmpty="All" />
          </Stack>
        }
      />
      <Loaded state={state}>
        {(data) => {
          const current = open ? data.items.find((s) => s.id === open) : undefined;
          return (
            <>
              {data.items.length === 0 ? (
                <Paper variant="outlined" sx={{ p: 3, textAlign: 'center' }}><Typography color="text.secondary">{Object.keys(filters).length ? 'Nothing matches these filters.' : 'No submissions yet.'}</Typography></Paper>
              ) : (
                <Paper variant="outlined" sx={{ overflowX: 'auto' }}>
                  <Table size="small">
                    <TableHead><TableRow><TableCell>From</TableCell><TableCell>Form</TableCell><TableCell>Subject</TableCell><TableCell>Received</TableCell><TableCell>Status</TableCell></TableRow></TableHead>
                    <TableBody>
                      {data.items.map((s) => (
                        <TableRow key={s.id} hover sx={{ cursor: 'pointer' }} onClick={() => setOpen(s.id)}>
                          <TableCell><Typography variant="body2" sx={{ fontWeight: 600 }}>{txt(s, 'name')}</Typography><Typography variant="caption" color="text.secondary">{txt(s, 'email')}</Typography></TableCell>
                          <TableCell>{name(FORM_TYPES, txt(s, 'formType'))}</TableCell>
                          <TableCell>{txt(s, 'subject') || '—'}</TableCell>
                          <TableCell>{day(s.createdAt)}</TableCell>
                          <TableCell><StatusChip label={name(SUBMISSION_STATUS, txt(s, 'status'))} tone={TONES[txt(s, 'status')] ?? 'neutral'} /></TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Paper>
              )}
              {current && <SubmissionDialog submission={current} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); state.reload(); }} />}
            </>
          );
        }}
      </Loaded>
    </Stack>
  );
}

function SubmissionDialog({ submission: s, onClose, onSaved }: Readonly<{ submission: Rec; onClose: () => void; onSaved: () => void }>) {
  const { org } = useSite();
  const [status, setStatus] = useState(txt(s, 'status') || 'new');
  const files = Array.isArray(s.values.attachments) ? (s.values.attachments as FileValue[]) : [];
  return (
    <FormDialog title={txt(s, 'subject') || `${name(FORM_TYPES, txt(s, 'formType'))} from ${txt(s, 'name')}`} description={`Received ${day(s.createdAt)}`} submitLabel="Save status" onClose={onClose}
      disabled={status === txt(s, 'status')}
      onSubmit={async () => { await updateRecord(org, 'submissions', s, { status }); onSaved(); }}>
      <KeyValues items={[
        ['Name', txt(s, 'name')],
        ['Email', <Link key="e" href={`mailto:${txt(s, 'email')}`}>{txt(s, 'email')}</Link>],
        ['Phone', txt(s, 'phone') || '—'],
        ['Company', txt(s, 'company') || '—'],
        ['Sent from', txt(s, 'pageUrl') || '—'],
      ]} />
      <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{txt(s, 'message') || 'No message.'}</Typography>
      {files.length > 0 && (
        <Stack spacing={0.5}>
          <Typography variant="subtitle2">Attachments</Typography>
          {files.map((f) => <Link key={f.id} href={fileUrl(org, f.id)} target="_blank" rel="noopener noreferrer">{f.name}</Link>)}
        </Stack>
      )}
      <Choice label="Status" value={status} onChange={setStatus} options={SUBMISSION_STATUS} />
    </FormDialog>
  );
}
