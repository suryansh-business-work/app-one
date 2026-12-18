/** Links people outside use to send files, without an account: make one, copy it once, see what came, stop it. */
import {
  check, type DataColumn, DataTable, errorMessage, fileSize, FormDialog, formatDateTime, notifyError, notifySuccess, Problem, request, SectionHeader, StatusChip,
  type Tone, useApi, useConfirm, z,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormGroup from '@mui/material/FormGroup';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { KINDS, libraryApi, nameOf, useLibrary, type Folders, type Kind, type Names, type UploadLink, type Visibility } from './api.ts';
import { FolderSelect, VisibilitySelect } from './FormBits.tsx';

const STATUS: Record<UploadLink['status'], { label: string; tone: Tone }> = {
  active: { label: 'Open', tone: 'good' }, full: { label: 'Full', tone: 'info' }, expired: { label: 'Expired', tone: 'neutral' }, revoked: { label: 'Stopped', tone: 'bad' },
};
const whole = (low: number, high: number) => z.coerce.number().int(`Enter a whole number from ${low} to ${high}.`).min(low, `Enter a whole number from ${low} to ${high}.`).max(high, `Enter a whole number from ${low} to ${high}.`);
const LINK = z.object({
  title: z.string().trim().min(2, 'Say what you ask for.').max(120),
  message: z.string().trim().max(1000),
  kinds: z.array(z.string()).min(1, 'Choose at least one type.'),
  maxFiles: whole(1, 100),
  maxMb: whole(1, 200),
  days: whole(1, 90),
});

function NewLink({ onClose, onMade }: Readonly<{ onClose: () => void; onMade: (url: string) => void }>) {
  const { org } = useLibrary();
  const folders = useApi<Folders>(libraryApi(org, '/folders'));
  const [form, setForm] = useState({ title: '', message: '', kinds: ['image', 'document'] as Kind[], maxFiles: '10', maxMb: '25', days: '7' });
  const [folder, setFolder] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('team');
  const [askName, setAskName] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (change: Partial<typeof form>) => setForm((f) => ({ ...f, ...change }));
  const text = (key: 'title' | 'message' | 'maxFiles' | 'maxMb' | 'days', label: string, more: object = {}) => (
    <TextField label={label} value={form[key]} onChange={(e) => set({ [key]: e.target.value })} error={Boolean(errors[key])} helperText={errors[key]} {...more} />
  );
  return (
    <FormDialog
      title="New upload link"
      description="Anyone who has the link can send files until it is full, expired or stopped. They see nothing else."
      submitLabel="Make the link"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(LINK, form);
        setErrors(checked.errors);
        if (!checked.ok) return;
        const made = await request<{ url: string }>(libraryApi(org, '/links'), { method: 'POST', body: { ...checked.value, folder: folder || null, visibility, askName } });
        onMade(made.url);
      }}
    >
      {text('title', 'What you ask for', { required: true, autoFocus: true, placeholder: 'Photos of the event' })}
      {text('message', 'Message (optional)', { multiline: true, minRows: 2 })}
      <FolderSelect label="Put the files in" folders={folders.data?.items ?? []} value={folder} onChange={setFolder} />
      <VisibilitySelect value={visibility} onChange={setVisibility} without="public" />
      <FormGroup row aria-label="What may be sent">
        {KINDS.map((k) => (
          <FormControlLabel
            key={k.value}
            label={k.many}
            control={<Checkbox size="small" checked={form.kinds.includes(k.value)} onChange={(e) => set({ kinds: e.target.checked ? [...form.kinds, k.value] : form.kinds.filter((x) => x !== k.value) })} />}
          />
        ))}
      </FormGroup>
      {errors.kinds && <Typography variant="caption" color="error">{errors.kinds}</Typography>}
      <Stack direction="row" spacing={1}>
        {text('maxFiles', 'Files in all', { type: 'number' })}
        {text('maxMb', 'Largest file (MB)', { type: 'number' })}
        {text('days', 'Days it works', { type: 'number' })}
      </Stack>
      <FormControlLabel control={<Switch checked={askName} onChange={(e) => setAskName(e.target.checked)} />} label="Ask for the sender’s name and email" />
    </FormDialog>
  );
}

export function UploadLinks({ title }: Readonly<{ title: string }>) {
  const { org } = useLibrary();
  const confirm = useConfirm();
  const links = useApi<{ items: UploadLink[]; people: Names }>(libraryApi(org, '/links'));
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(made);
      notifySuccess('Link copied.');
    } catch {
      notifyError('The link could not be copied. Select it and copy it yourself.');
    }
  };
  const stop = async (link: UploadLink) => {
    if (!(await confirm({ title: `Stop “${link.title}”?`, message: 'Nobody can send files through it any more. What came stays in the library.', confirmLabel: 'Stop link', destructive: true }))) return;
    try {
      await request(libraryApi(org, `/links/${link.id}/revoke`), { method: 'POST' });
      notifySuccess('Link stopped.');
      links.reload();
    } catch (e) {
      notifyError(errorMessage(e));
    }
  };
  const columns: DataColumn<UploadLink>[] = [
    { field: 'title', header: 'Asks for', hideable: false },
    { field: 'status', header: 'Status', type: 'enum', options: Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })), render: (l) => <StatusChip {...STATUS[l.status]} /> },
    { field: 'files', header: 'Files', type: 'number', render: (l) => `${l.files} of ${l.maxFiles} (${fileSize(l.bytes)})` },
    { field: 'folderPath', header: 'Folder', value: (l) => l.folderPath ?? 'Top level' },
    { field: 'kinds', header: 'Takes', filterable: false, value: (l) => `${l.kinds.map((k) => KINDS.find((x) => x.value === k)!.many).join(', ')}, up to ${l.maxMb} MB` },
    { field: 'expiresAt', header: 'Works until', type: 'datetime', render: (l) => formatDateTime(l.expiresAt) },
    { field: 'createdBy', header: 'Made by', value: (l) => nameOf(links.data!.people, l.createdBy) },
    { field: 'stop', header: 'Actions', type: 'actions', render: (l) => l.status === 'active' && <Button size="small" color="error" onClick={() => void stop(l)}>Stop</Button> },
  ];
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Ask people outside the organization for files, without giving them an account." actions={<Button variant="contained" onClick={() => setMaking(true)}>New upload link</Button>} />
      {made && (
        <Alert severity="success" onClose={() => setMade('')}>
          <Typography variant="body2">Copy the link now. It is shown only once.</Typography>
          <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
            <TextField size="small" label="Upload link" value={made} fullWidth slotProps={{ input: { readOnly: true } }} />
            <Button variant="outlined" color="inherit" onClick={() => void copy()}>Copy</Button>
          </Stack>
        </Alert>
      )}
      {links.error && <Problem error={links.error} retry={links.reload} />}
      {links.data && (
        <DataTable<UploadLink>
          tableId="uploads-links"
          ariaLabel="Upload links"
          columns={columns}
          rows={links.data.items}
          getRowId={(l) => l.id}
          defaultSort={{ field: 'expiresAt', dir: 'desc' }}
          savedViews={false}
          emptyText="No upload links yet."
        />
      )}
      {making && <NewLink onClose={() => setMaking(false)} onMade={(url) => { setMaking(false); setMade(url); links.reload(); }} />}
    </Stack>
  );
}
