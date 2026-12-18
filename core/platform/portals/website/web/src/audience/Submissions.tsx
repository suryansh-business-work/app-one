/** Contact submissions: what visitors sent through the site's forms, who answers each one, and where it stands. */
import {
  fileUrl, FormDialog, KeyValues, ModuleDataTable, recordApi, request, SectionHeader, StaffPicker, StatusChip, useApi, usePortal,
  type ColumnFilter, type DataColumn, type FileValue, type Tone,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMemo, useRef, useState } from 'react';
import { deleteRecord, heldPath, siteApi, txt, updateRecord, type HeldFile, type HeldFiles, type Rec } from '../api.ts';
import { Choice, day, Field, Loaded, useAct, useParam, useSite } from '../common.tsx';

export const SUBMISSION_STATUS: ReadonlyArray<readonly [string, string]> = [['new', 'New'], ['in-progress', 'In progress'], ['resolved', 'Resolved'], ['archived', 'Archived'], ['spam', 'Spam']];
export const FORM_TYPES: ReadonlyArray<readonly [string, string]> = [['contact', 'Contact'], ['demo', 'Demo request'], ['quote', 'Quote request'], ['careers', 'Careers'], ['newsletter', 'Newsletter'], ['other', 'Other']];
const TONES: Record<string, Tone> = { new: 'info', 'in-progress': 'warn', resolved: 'good', archived: 'neutral', spam: 'bad' };
const name = (options: ReadonlyArray<readonly [string, string]>, v: string) => options.find(([k]) => k === v)?.[1] ?? v;

/** The table's columns: who it is from with their email, when it came, and a coloured status. */
const shape = (columns: DataColumn<Rec>[]): DataColumn<Rec>[] => [
  ...columns.filter((c) => c.field !== 'updatedAt').map((c) => {
    if (c.field === 'name') return { ...c, header: 'From', render: (s: Rec) => <><Typography variant="body2" sx={{ fontWeight: 600 }}>{txt(s, 'name')}</Typography><Typography variant="caption" color="text.secondary">{txt(s, 'email')}</Typography></> };
    if (c.field === 'status') return { ...c, filterable: false, render: (s: Rec) => <StatusChip label={name(SUBMISSION_STATUS, txt(s, 'status'))} tone={TONES[txt(s, 'status')] ?? 'neutral'} /> };
    if (c.field === 'email') return { ...c, hidden: true }; // Under the name already.
    return c.field === 'formType' ? { ...c, filterable: false, render: (s: Rec) => name(FORM_TYPES, txt(s, 'formType')) } : c;
  }),
  { field: 'createdAt', header: 'Received', type: 'datetime', filterable: false, render: (s) => day(s.createdAt) },
];

export function Submissions({ title }: Readonly<{ title: string }>) {
  const { definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'submissions')!;
  const [status, setStatus] = useState('');
  const [formType, setFormType] = useState('');
  const [open, setOpen] = useParam('submission');
  const refetch = useRef<(() => void) | null>(null);
  const filters = useMemo<ColumnFilter[]>(
    () => Object.entries({ status, formType }).filter(([, value]) => value).map(([field, value]) => ({ field, op: 'eq', value })),
    [status, formType],
  );
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Messages from the website's forms. Contact, demo and quote requests also reach the CRM." />
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <div style={{ flex: '0 1 200px' }}><Choice label="Form" value={formType} onChange={setFormType} options={FORM_TYPES} allowEmpty="All forms" /></div>
        <div style={{ flex: '0 1 200px' }}><Choice label="Status" value={status} onChange={setStatus} options={SUBMISSION_STATUS} allowEmpty="All" /></div>
      </Stack>
      <ModuleDataTable module={module} tableId="website-submissions" columns={shape} defaultSort={{ field: 'createdAt', dir: 'desc' }} externalFilters={filters} refetchRef={refetch} onRowClick={(s) => setOpen(s.id)}
        emptyText={filters.length ? 'Nothing matches these filters.' : 'No submissions yet.'} searchPlaceholder="Search submissions" />
      {open && <SubmissionDialog key={open} id={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); refetch.current!(); }} />}
    </Stack>
  );
}

function SubmissionDialog({ id, onClose, onChanged }: Readonly<{ id: string; onClose: () => void; onChanged: () => void }>) {
  const { org } = useSite();
  const act = useAct();
  const state = useApi<Rec>(recordApi(org, 'submissions', id));
  // What was changed here; the rest shows as it is saved.
  const [edit, setEdit] = useState<Partial<Record<'status' | 'assignee' | 'note', string>>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const s = state.data;
  const value = (key: 'status' | 'assignee' | 'note') => edit[key] ?? txt(s, key);
  const set = (key: 'status' | 'assignee' | 'note') => (next: string) => setEdit((e) => ({ ...e, [key]: next }));
  const changed = Object.entries(edit).some(([key, next]) => next !== txt(s, key));
  const files = Array.isArray(s?.values.attachments) ? (s.values.attachments as FileValue[]) : [];
  const remove = async (gone: Rec) => {
    const ask = { title: 'Delete this submission?', message: `The message from ${txt(gone, 'name')} and its files are deleted.`, confirmLabel: 'Delete', destructive: true };
    if (await act(() => deleteRecord(org, 'submissions', gone), { ask, done: 'Submission deleted' })) onChanged();
  };
  return (
    <FormDialog title={s ? txt(s, 'subject') || `${name(FORM_TYPES, txt(s, 'formType'))} from ${txt(s, 'name')}` : 'Submission'} description={s && `Received ${day(s.createdAt)}`} onClose={onClose}
      disabled={!changed} onFieldErrors={setErrors}
      onSubmit={async () => {
        await updateRecord(org, 'submissions', s!, Object.fromEntries(Object.entries(edit).map(([key, next]) => [key, next.trim() || null]))); // Save is off until it is loaded and changed.
        onChanged();
      }}>
      <Loaded state={state}>
        {(sub) => (
          <>
            <KeyValues items={[
              ['Name', txt(sub, 'name')],
              ['Email', <Link key="e" href={`mailto:${txt(sub, 'email')}`}>{txt(sub, 'email')}</Link>],
              ['Phone', txt(sub, 'phone') || '—'],
              ['Company', txt(sub, 'company') || '—'],
              ['Sent from', txt(sub, 'pageUrl') || '—'],
            ]} />
            <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{txt(sub, 'message') || 'No message.'}</Typography>
            {files.length > 0 && (
              <Stack spacing={0.5}>
                <Typography variant="subtitle2" component="h3">Attachments</Typography>
                {files.map((f) => <Link key={f.id} href={fileUrl(org, f.id)} target="_blank" rel="noopener noreferrer">{f.name}</Link>)}
              </Stack>
            )}
            <Held submission={sub.id} />
            <Choice label="Status" value={value('status')} onChange={set('status')} options={SUBMISSION_STATUS} error={errors.status} />
            <StaffPicker label="Who answers it" value={value('assignee') || null} onChange={(m) => set('assignee')(m?.email ?? '')} error={!!errors.assignee} helperText={errors.assignee} />
            <Field label="Note" value={value('note')} onChange={set('note')} error={errors.note} help="Only your team sees this" multiline />
            <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
              <Button variant="outlined" href={`mailto:${txt(sub, 'email')}?subject=${encodeURIComponent(`Re: ${txt(sub, 'subject') || 'your message'}`)}`}>Reply by email</Button>
              <Button color="error" onClick={() => void remove(sub)}>Delete</Button>
            </Stack>
          </>
        )}
      </Loaded>
    </FormDialog>
  );
}

const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Files that came with it and were held back: not a picture, a PDF or a plain office file. */
function Held({ submission }: Readonly<{ submission: string }>) {
  const { org } = useSite();
  const act = useAct();
  const state = useApi<HeldFiles>(siteApi(org, `submissions/${encodeURIComponent(submission)}/held`));
  if (!state.data?.files.length) return null;
  const { files, canOpen } = state.data;
  const remove = async (f: HeldFile) => {
    const ask = { title: `Delete ${f.name}?`, confirmLabel: 'Delete', destructive: true };
    if (await act(() => request(heldPath(org, submission, f.id), { method: 'DELETE' }), { ask, done: `${f.name} is deleted` })) state.reload();
  };
  return (
    <Stack spacing={0.5} component="section" aria-label="Files held back">
      <Typography variant="subtitle2" component="h3">Files held back</Typography>
      <Typography variant="body2" color="text.secondary">{canOpen ? 'These files can harm your computer. Open one only when you know who sent it and you expected it.' : 'These files may not be safe. Only an owner or admin can download them.'}</Typography>
      {files.map((f) => (
        <Stack key={f.id} direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
          <Typography variant="body2" sx={{ flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' }}>{f.name} ({size(f.size)}). {f.reason}. Deleted on {day(f.deletedOn)}.</Typography>
          {canOpen && <Button size="small" href={heldPath(org, submission, f.id)} download aria-label={`Download ${f.name}`}>Download</Button>}
          {canOpen && <Button size="small" color="error" onClick={() => void remove(f)} aria-label={`Delete ${f.name}`}>Delete</Button>}
        </Stack>
      ))}
    </Stack>
  );
}
