/**
 * Account deletions: who asked, how many days are left, and for one request the places the person must be removed
 * from, what Tech itself still knows about them, and every step so far.
 */
import { Card, check, DetailDrawer, FormDialog, formatDate, formatDateTime, KeyValues, PanelSection, SectionHeader, useParam, usePortal, type z } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { deletionPath, deletionsPath, requestDeletion, stepDeletion, str, tickPlace, type DeletionDetail, type DeletionRow, type Deletions, type DeletionStep } from './api.ts';
import { Empty, History, Loaded, Rows, Stats, Status, useAct } from './common.tsx';
import { cancelSchema, completeSchema, deletionRequestSchema, moveSchema, rejectSchema } from './schemas.ts';

const LIVE = ['deletion-requests'];
const FILTERS = [['', 'All requests'], ['pending', 'Waiting'], ['completed', 'Deleted'], ['rejected', 'Rejected'], ['cancelled', 'Cancelled']] as const;
const CHANNELS = [['app', 'App'], ['website', 'Website'], ['email', 'Email'], ['support', 'Support']] as const;

const left = (d: DeletionRow) => (d.daysRemaining === null ? '—' : d.daysRemaining === 0 ? 'Due now' : `${d.daysRemaining} days`);
const day = (v: unknown) => (str(v) ? formatDate(str(v)) : '—');

export function AccountDeletions({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [opened, setOpened] = useParam('request');
  const [adding, setAdding] = useState(false);
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="A request waits before the account is deleted, so the person can change their mind. The wait, and the places customers are kept in, are set under Settings."
        actions={<Button variant="contained" color="inherit" onClick={() => setAdding(true)}>Record a request</Button>}
      />
      <Loaded<Deletions> path={deletionsPath(org.slug)} live={LIVE}>
        {(d, reload) => (
          <>
            <Stats
              items={[
                ['Waiting', d.items.filter((r) => r.values.status === 'pending').length],
                ['Due now', d.items.filter((r) => r.daysRemaining === 0).length],
                ['A request waits', `${d.retentionDays} days`],
                ['On its day', d.autoComplete ? 'Closes by itself' : 'Someone closes it', d.autoComplete ? 'once every place is ticked' : undefined],
              ]}
            />
            <Requests items={d.items} open={setOpened} />
            {adding && <NewDeletion onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />}
            <DetailDrawer open={opened !== null} onClose={() => setOpened(null)} title={str(d.items.find((r) => r.id === opened)?.values.email) || 'Deletion request'} width="md">
              {opened && (
                <Loaded<DeletionDetail> path={deletionPath(org.slug, opened)} live={LIVE}>
                  {(one, again) => <Request detail={one} reload={() => { again(); reload(); }} />}
                </Loaded>
              )}
            </DetailDrawer>
          </>
        )}
      </Loaded>
    </Stack>
  );
}

function Requests({ items, open }: Readonly<{ items: DeletionRow[]; open: (id: string) => void }>) {
  const [find, setFind] = useState('');
  const [state, setState] = useState('');
  const q = find.trim().toLowerCase();
  const shown = items.filter((r) => (!state || r.values.status === state) && [r.values.email, r.values.name].some((v) => str(v).toLowerCase().includes(q)));
  return (
    <Card>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 1 }}>
        <TextField label="Find a person" type="search" value={find} onChange={(e) => setFind(e.target.value)} fullWidth />
        <TextField select label="Show" value={state} onChange={(e) => setState(e.target.value)} sx={{ minWidth: 180 }}>
          {FILTERS.map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
        </TextField>
      </Stack>
      <Rows
        label="Deletion requests" head={['Person', 'Requested', 'Deletes on', 'Left', 'Status', 'Open']}
        empty={items.length === 0 ? 'No one has asked for their account to be deleted.' : 'No request fits.'}
        rows={shown.map((r) => ({
          key: r.id,
          cells: [
            <div key="p">{str(r.values.email)}<Typography variant="caption" color="text.secondary" component="div">{str(r.values.reason)}</Typography></div>,
            day(r.values.requestedAt), day(r.values.scheduledDeleteAt), left(r), <Status key="s" value={r.values.status} />,
            <Button key="o" color="inherit" aria-label={`Open ${str(r.values.email)}`} onClick={() => open(r.id)}>Open</Button>,
          ],
        }))}
      />
    </Card>
  );
}

function Request({ detail: { request: r, places, traces, history, canManage: manage }, reload }: Readonly<{ detail: DeletionDetail; reload: () => void }>) {
  const { org } = usePortal();
  const { busy, act } = useAct();
  const [step, setStep] = useState<DeletionStep | null>(null);
  const v = r.values;
  const waits = v.status === 'pending';
  const open = places.filter((p) => !p.done).length;
  const button = (to: DeletionStep, label: string, off = false) => <Button variant="outlined" color={to === 'reject' ? 'error' : 'inherit'} disabled={busy || off} onClick={() => setStep(to)}>{label}</Button>;
  return (
    <>
      {waits && (
        <PanelSection title="What to do">
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
            {manage && button('complete', 'Mark deleted', open > 0)}
            {manage && button('schedule', 'Move the day')}
            {button('cancel', 'They changed their mind')}
            {manage && button('reject', 'Reject')}
          </Stack>
          {manage && open > 0 && <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>First remove the person from every place below: {open} left.</Typography>}
          {!manage && <Alert severity="info" sx={{ mt: 1 }}>Only the organization&apos;s owners and admins tick places and close a request as deleted.</Alert>}
        </PanelSection>
      )}
      <PanelSection title="Places to remove the person from">
        {places.length === 0 && <Empty>No place is set. Owners and admins list them under Settings.</Empty>}
        {places.map((p) => (
          <FormControlLabel
            key={p.name} sx={{ display: 'flex' }}
            control={<Checkbox checked={p.done} disabled={busy || !manage || !waits} onChange={(_, done) => void act(() => tickPlace(org.slug, r.id, p.name, done).then(reload), done ? `Gone from ${p.name}.` : 'The tick is taken back.')} />}
            label={<>{p.name}{p.at && <Typography variant="caption" color="text.secondary" component="div">{formatDateTime(p.at)} · {p.by}</Typography>}</>}
          />
        ))}
      </PanelSection>
      {waits && (
        <PanelSection title="What Tech knows about them">
          <KeyValues items={traces.map((t) => [t.what, String(t.count)])} />
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>This goes by itself when the request is closed as deleted.</Typography>
        </PanelSection>
      )}
      <PanelSection title="Details">
        <KeyValues
          items={[
            ['Status', <Status key="s" value={v.status} />], ['Days left', left(r)],
            ['Name', str(v.name)], ['Asked through', CHANNELS.find(([c]) => c === v.channel)?.[1]],
            ['Requested', day(v.requestedAt)], ['Deletes on', day(v.scheduledDeleteAt)],
            ['Closed', day(v.completedAt)], ['Closed by', str(v.decidedBy)],
            ['Reason', str(v.reason)], ['Note', str(v.note)],
          ]}
        />
      </PanelSection>
      {str(v.purgeLog) && <PanelSection title="What was removed"><Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{str(v.purgeLog)}</Typography></PanelSection>}
      <PanelSection title="History"><History lines={history} empty="Nothing happened yet." /></PanelSection>
      {step && <StepDialog row={r} step={step} onClose={() => setStep(null)} onDone={() => { setStep(null); reload(); }} />}
    </>
  );
}

type Ask = { key: string; label: string; help?: string; rows?: number; type?: string };
const STEPS: Record<DeletionStep, { title: string; submit: string; schema: z.ZodType<object>; asks: Ask[] }> = {
  complete: {
    title: 'Mark the account deleted', submit: 'Mark deleted', schema: completeSchema,
    asks: [{ key: 'note', label: 'Note', rows: 2 }, { key: 'purgeLog', label: 'What else was removed', rows: 3, help: 'The places and what Tech removes are listed by themselves.' }],
  },
  schedule: {
    title: 'Move the day', submit: 'Move', schema: moveSchema,
    asks: [{ key: 'date', label: 'Delete on', type: 'date' }, { key: 'reason', label: 'Why', rows: 2 }],
  },
  cancel: { title: 'Keep the account', submit: 'Keep the account', schema: cancelSchema, asks: [{ key: 'note', label: 'Note', rows: 2, help: 'The request is cancelled; nothing is deleted.' }] },
  reject: { title: 'Reject the request', submit: 'Reject', schema: rejectSchema, asks: [{ key: 'note', label: 'Why it is rejected', rows: 2 }] },
};

function StepDialog({ row, step, onClose, onDone }: Readonly<{ row: DeletionRow; step: DeletionStep; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const { title, submit, schema, asks } = STEPS[step];
  const [draft, setDraft] = useState<Record<string, string>>({ note: '', purgeLog: '', reason: '', date: str(row.values.scheduledDeleteAt) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={title} description={str(row.values.email)} submitLabel={submit} danger={step === 'reject' || step === 'complete'} onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(schema, Object.fromEntries(asks.map((a) => [a.key, draft[a.key]])));
        if (!checked.ok) return { fields: checked.errors };
        await stepDeletion(org.slug, row.id, step, checked.value);
        onDone();
      }}
    >
      {asks.map((a) => (
        <TextField
          key={a.key} label={a.label} type={a.type} value={draft[a.key]} onChange={(e) => setDraft((d) => ({ ...d, [a.key]: e.target.value }))}
          error={Boolean(errors[a.key])} helperText={errors[a.key] ?? a.help} multiline={Boolean(a.rows)} minRows={a.rows} fullWidth
          slotProps={a.type ? { inputLabel: { shrink: true } } : undefined}
        />
      ))}
    </FormDialog>
  );
}

function NewDeletion({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState({ email: '', name: '', reason: '', channel: 'app' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const field = (key: keyof typeof draft, label: string) => ({
    label, value: draft[key], onChange: (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value })), error: Boolean(errors[key]), helperText: errors[key], fullWidth: true,
  });
  return (
    <FormDialog
      title="Record a deletion request" submitLabel="Record" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(deletionRequestSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        await requestDeletion(org.slug, checked.value);
        onDone();
      }}
    >
      <TextField {...field('email', 'Email')} type="email" />
      <TextField {...field('name', 'Name')} />
      <TextField {...field('channel', 'Asked through')} select>
        {CHANNELS.map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
      </TextField>
      <TextField {...field('reason', 'Reason')} multiline minRows={2} />
    </FormDialog>
  );
}
