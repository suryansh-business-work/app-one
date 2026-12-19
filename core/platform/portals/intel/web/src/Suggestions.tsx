/** Suggestions: notes that wait for a second person. Owners and admins see all and decide, the others see their own. */
import { DetailDrawer, Empty, KeyValues, Loading, Problem, SectionHeader, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import TableCell from '@mui/material/TableCell';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type ComponentProps } from 'react';
import { decideSuggestion, suggestionsPath, withdrawSuggestion, type Suggestion, type SuggestionList, type SuggestionStatus } from './api.ts';
import { count, ListTable, SelectField, useAct, useParam, when } from './common.tsx';
import { seenBy } from './NoteForm.tsx';

const STATUS: Record<SuggestionStatus, ComponentProps<typeof StatusChip>> = {
  waiting: { label: 'Waiting', tone: 'warn' },
  approved: { label: 'Approved', tone: 'good' },
  declined: { label: 'Declined', tone: 'bad' },
  withdrawn: { label: 'Withdrawn' },
  expired: { label: 'Nobody decided in time' },
};
const STATUSES = Object.entries(STATUS).map(([value, { label }]) => ({ value, label: String(label) }));

function Words({ title, text }: Readonly<{ title: string; text: string }>) {
  return (
    <div>
      <Typography variant="subtitle2">{title}</Typography>
      <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{text}</Typography>
    </div>
  );
}

function SuggestionDrawer({ suggestion: s, onClose, onDone }: Readonly<{ suggestion: Suggestion; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const { busy, act } = useAct();
  const [reason, setReason] = useState('');
  const run = async (change: () => Promise<Suggestion>, done: string) => { if (await act(change, done)) onDone(); };
  const decide = (approve: boolean) => run(() => decideSuggestion(org.slug, s.id, { approve, reason }), approve ? 'Approved. The note is in the library.' : 'Declined.');
  const items: Array<[string, string]> = [
    ['Who finds it', seenBy(s.visibility)], ['Folder', s.folder], ['Tags', s.tags.join(', ')], ['Suggested by', s.by], ['Suggested', when(s.at)], ['Why', s.why],
  ];
  if (s.status === 'waiting') items.push(['Ends', when(s.expiresAt)]);
  if (s.decidedBy) items.push(['Decided by', s.decidedBy], ['Decided', when(s.decidedAt)], ['Reason', s.reason]);
  return (
    <DetailDrawer
      open onClose={onClose} title={s.title} subtitle={s.was ? 'Changes a note of the library' : 'A new note'}
      footer={(s.mayDecide || s.mayWithdraw) && (
        <>
          {s.mayWithdraw && <Button disabled={busy} onClick={() => void run(() => withdrawSuggestion(org.slug, s.id), 'Suggestion withdrawn.')}>Withdraw</Button>}
          {s.mayDecide && <Button color="error" disabled={busy} onClick={() => void decide(false)}>Decline</Button>}
          {s.mayDecide && <Button variant="contained" disabled={busy} onClick={() => void decide(true)}>Approve</Button>}
        </>
      )}
    >
      <Stack spacing={2}>
        <div><StatusChip {...STATUS[s.status]} /></div>
        <Words title={s.was ? 'New text' : 'Text'} text={s.body} />
        {s.was && <Words title="Text when it was suggested" text={s.was} />}
        <KeyValues items={items} />
        {s.mayDecide && <TextField size="small" label="A word to them" value={reason} onChange={(e) => setReason(e.target.value)} slotProps={{ htmlInput: { maxLength: 500 } }} />}
      </Stack>
    </DetailDrawer>
  );
}

export function Suggestions({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [open, setOpen] = useParam('suggestion');
  const [status, setStatus] = useState('');
  const { data, error, loading, reload } = useApi<SuggestionList>(suggestionsPath(org.slug, status));
  const items = data?.items ?? [];
  const shown = items.find((s) => s.id === open);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Notes that wait for an owner or admin before they enter the library. Nobody decides about their own." />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
        <SelectField label="State" all="All" value={status} onChange={setStatus} options={STATUSES} width={180} />
        {data && <Typography variant="body2" color="text.secondary">{data.waiting ? `${count(data.waiting, 'suggestion waits', 'suggestions wait')}.` : 'Nothing waits.'}</Typography>}
      </Stack>
      {error && <Problem error={error} retry={reload} />}
      {!data && loading && <Loading />}
      {data && !items.length && <Empty>{status ? 'No suggestion fits.' : 'No suggestions yet. Press “Add to library” under an answer, or write a note in the library.'}</Empty>}
      {items.length > 0 && (
        <ListTable label="Suggestions" head={['Note', 'Suggested by', 'Suggested', 'State']}>
          {items.map((s) => (
            <TableRow key={s.id} hover>
              <TableCell><Link component="button" type="button" onClick={() => setOpen(s.id)} sx={{ fontWeight: 600, textAlign: 'left' }}>{s.title}</Link></TableCell>
              <TableCell>{s.by}</TableCell>
              <TableCell>{when(s.at)}</TableCell>
              <TableCell><StatusChip {...STATUS[s.status]} /></TableCell>
            </TableRow>
          ))}
        </ListTable>
      )}
      {shown && <SuggestionDrawer key={shown.id} suggestion={shown} onClose={() => setOpen('')} onDone={() => { setOpen(''); reload(); }} />}
    </Stack>
  );
}
