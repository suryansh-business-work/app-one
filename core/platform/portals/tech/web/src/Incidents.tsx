/** Incidents: one incident's updates, newest first, the form that posts the next one, and all the records. */
import {
  Card, check, FormDialog, formatDateTime, listQuery, moduleApi, SectionHeader, useConfirm, usePortal, withQuery, type PortalRecord, type RecordPage,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { postUpdate, removeUpdate, rewordUpdate, str, timelinePath, type Timeline, type Update } from './api.ts';
import { EmbeddedModule, Empty, Loaded, Status, useAct } from './common.tsx';
import { INCIDENT_STEPS, updateSchema } from './schemas.ts';

const LIVE = ['incidents'];
const RECENT = listQuery({ sort: { field: 'startedAt', dir: 'desc' }, page: 1, pageSize: 50 });

export function Incidents({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [picked, setPicked] = useState('');
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="What broke, who leads the fix, and what you told people meanwhile. Posting an update also moves the incident to that state." />
      <Loaded<RecordPage> path={withQuery(moduleApi(org.slug, 'incidents'), RECENT)} live={LIVE}>
        {({ items }) => {
          const current = items.find((i) => i.id === picked) ?? items.find((i) => i.values.status !== 'resolved') ?? items[0];
          if (!current) return null;
          return (
            <Card title="Updates">
              <Stack spacing={2}>
                <TextField select label="Incident" value={current.id} onChange={(e) => setPicked(e.target.value)} sx={{ maxWidth: 480 }}>
                  {items.map((i) => <MenuItem key={i.id} value={i.id}>{str(i.values.title)}</MenuItem>)}
                </TextField>
                <Loaded<Timeline> key={current.id} path={timelinePath(org.slug, current.id)} live={LIVE}>{(t, reload) => <Updates timeline={t} reload={reload} />}</Loaded>
              </Stack>
            </Card>
          );
        }}
      </Loaded>
      <EmbeddedModule module="incidents" title="All incidents" />
    </Stack>
  );
}

function Updates({ timeline: { incident, updates }, reload }: Readonly<{ timeline: Timeline; reload: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const { act } = useAct();
  const [writing, setWriting] = useState<Update | 'new' | null>(null);
  const remove = async (u: Update) => {
    const sure = await confirm({ title: 'Delete this update?', message: 'It also leaves the status page. The incident keeps its state.', confirmLabel: 'Delete', destructive: true });
    if (sure) await act(() => removeUpdate(org.slug, incident.id, u.id!).then(reload), 'Deleted.');
  };
  return (
    <>
      {incident.values.public !== true && <Alert severity="info">This incident is not on the status page, so only your team reads these updates.</Alert>}
      <Box><Button variant="contained" color="inherit" onClick={() => setWriting('new')}>Post an update</Button></Box>
      {updates.length === 0 && <Empty>No update yet.</Empty>}
      {updates.map((u) => (
        <Box component="article" key={u.id} sx={{ borderLeft: 2, borderColor: 'divider', pl: 1.5 }}>
          <Status value={u.status} />
          <Typography variant="body2" sx={{ my: 0.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{u.message}</Typography>
          <Typography variant="caption" color="text.secondary" component="div">{formatDateTime(u.at)} · {u.by}{u.edited && ' · edited'}</Typography>
          <Button color="inherit" onClick={() => setWriting(u)}>Edit</Button>
          <Button color="error" onClick={() => void remove(u)}>Delete</Button>
        </Box>
      ))}
      {writing && <UpdateDialog incident={incident} update={writing === 'new' ? null : writing} onClose={() => setWriting(null)} onDone={() => { setWriting(null); reload(); }} />}
    </>
  );
}

function UpdateDialog({ incident, update, onClose, onDone }: Readonly<{ incident: PortalRecord; update: Update | null; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [status, setStatus] = useState(str(incident.values.status));
  const [message, setMessage] = useState(update ? update.message : '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={update ? 'Edit the update' : 'Post an update'}
      submitLabel={update ? 'Save' : 'Post'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(updateSchema, { status, message });
        if (!checked.ok) return { fields: checked.errors };
        if (update) await rewordUpdate(org.slug, incident.id, update.id!, checked.value.message);
        else await postUpdate(org.slug, incident.id, checked.value);
        onDone();
      }}
    >
      {!update && (
        <TextField select label="The incident is now" value={status} onChange={(e) => setStatus(e.target.value)} fullWidth>
          {INCIDENT_STEPS.map((s) => <MenuItem key={s} value={s}><Status value={s} /></MenuItem>)}
        </TextField>
      )}
      <TextField label="What to tell people" value={message} onChange={(e) => setMessage(e.target.value)} error={Boolean(errors.message)} helperText={errors.message ?? 'Plain words: what is wrong, what you do about it, when you write again.'} multiline minRows={4} fullWidth />
    </FormDialog>
  );
}
