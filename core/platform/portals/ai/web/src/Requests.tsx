import { check, FormDialog, KeyValues, SectionHeader, StatusChip, useApi, usePortal, type PortalRecord, type RecordPage, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import { useState } from 'react';
import { decideRequest, listPath, num, str } from './api.ts';
import { Empty, Loading, Problem, usd, useIsAdmin, when } from './common.tsx';
import { RequestDialog } from './Limits.tsx';
import { decisionSchema, type DecisionForm } from './schemas.ts';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  pending: { label: 'Waiting', tone: 'warn' },
  approved: { label: 'Given', tone: 'good' },
  rejected: { label: 'Declined', tone: 'bad' },
};

function Status({ value }: Readonly<{ value: unknown }>) {
  const s = STATUS[str(value)];
  return s ? <StatusChip label={s.label} tone={s.tone} /> : <StatusChip label={str(value) || '—'} />;
}

/** Give (for this period, or by raising the limit for good) or decline, with a note. */
function AnswerDialog({ request, onDone, onClose }: Readonly<{ request: PortalRecord; onDone: (stillStopped: boolean) => void; onClose: () => void }>) {
  const { org } = usePortal();
  const v = request.values;
  const [form, setForm] = useState<DecisionForm>({ approve: true, amountUsd: String(num(v.requestedUsd) ?? ''), mode: 'this-period', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`Request from ${str(v.requestedBy)}`}
      submitLabel={form.approve ? 'Give' : 'Decline'}
      danger={!form.approve}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const c = check(decisionSchema, form);
        setErrors(c.errors);
        if (!c.ok) return;
        const res = await decideRequest(org.slug, request.id, {
          approve: c.value.approve,
          amountUsd: c.value.approve ? Number(c.value.amountUsd) : undefined,
          mode: c.value.mode,
          note: c.value.note,
        });
        onDone(res.stillStopped);
      }}
    >
      <KeyValues
        items={[
          ['Asked for', usd(num(v.requestedUsd))],
          ['Limit when asked', num(v.limitUsd) === null ? 'No limit' : usd(num(v.limitUsd))],
          ['Used when asked', usd(num(v.usedUsd))],
          ['For', str(v.scope) === 'person' ? str(v.target) : `${str(v.scope)} ${str(v.target)}`],
          ['Why', str(v.reason)],
        ]}
      />
      <RadioGroup row value={form.approve ? 'give' : 'decline'} onChange={(e) => setForm({ ...form, approve: e.target.value === 'give' })} aria-label="Answer">
        <FormControlLabel value="give" control={<Radio />} label="Give" />
        <FormControlLabel value="decline" control={<Radio />} label="Decline" />
      </RadioGroup>
      {form.approve && (
        <>
          <TextField label="USD to give" value={form.amountUsd} onChange={(e) => setForm({ ...form, amountUsd: e.target.value })} error={!!errors.amountUsd} helperText={errors.amountUsd} inputMode="decimal" />
          <RadioGroup value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value as DecisionForm['mode'] })} aria-label="How long">
            <FormControlLabel value="this-period" control={<Radio />} label="Extra for this period only" />
            <FormControlLabel value="always" control={<Radio />} label="Raise the limit for every period" />
          </RadioGroup>
        </>
      )}
      <TextField label={form.approve ? 'Note (optional)' : 'Why you decline'} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} error={!!errors.note} helperText={errors.note} multiline minRows={2} />
    </FormDialog>
  );
}

/** Requests for more AI usage: admins answer them; members see their own and ask. */
export function Requests({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [answering, setAnswering] = useState<PortalRecord | null>(null);
  const [asking, setAsking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { data, error, reload } = useApi<RecordPage>(listPath(org.slug, 'limit-requests'));
  const items = (data?.items ?? []).filter((r) => !admin || filter === 'all' || r.values.status === 'pending');
  const waiting = !admin && (data?.items ?? []).some((r) => r.values.status === 'pending');

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description={admin ? 'People asking for more AI usage. Give extra for this period, raise the limit, or decline with a reason.' : 'Your requests for more AI usage and their answers.'}
        actions={admin ? (
          <ToggleButtonGroup size="small" exclusive value={filter} aria-label="Show" onChange={(_, v: typeof filter | null) => v && setFilter(v)}>
            <ToggleButton value="pending">Waiting</ToggleButton>
            <ToggleButton value="all">All</ToggleButton>
          </ToggleButtonGroup>
        ) : <Button variant="contained" size="small" disabled={waiting} onClick={() => setAsking(true)}>Ask for more</Button>}
      />
      {notice && <Alert severity="warning" onClose={() => setNotice(null)}>{notice}</Alert>}
      {waiting && <Alert severity="info">You already have a request waiting for an answer.</Alert>}
      {error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : items.length === 0 ? (
        <Empty>{admin ? (filter === 'pending' ? 'No requests are waiting.' : 'No requests yet.') : 'You have not asked for more yet.'}</Empty>
      ) : (
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small" aria-label="Requests">
            <TableHead>
              <TableRow>
                {admin && <TableCell>From</TableCell>}
                <TableCell align="right">Asked for</TableCell><TableCell>Why</TableCell><TableCell>Sent</TableCell><TableCell>Status</TableCell><TableCell>Answer</TableCell>
                {admin && <TableCell />}
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((r) => (
                <TableRow key={r.id}>
                  {admin && <TableCell>{str(r.values.requestedBy)}</TableCell>}
                  <TableCell align="right">{usd(num(r.values.requestedUsd))}</TableCell>
                  <TableCell sx={{ maxWidth: 320 }}>{str(r.values.reason)}</TableCell>
                  <TableCell>{when(r.createdAt)}</TableCell>
                  <TableCell><Status value={r.values.status} /></TableCell>
                  <TableCell>
                    {r.values.status === 'approved' && `${usd(num(r.values.grantedUsd))} ${r.values.grantMode === 'always' ? 'every period' : 'this period'}`}
                    {str(r.values.decisionNote) && ` ${str(r.values.decisionNote)}`}
                  </TableCell>
                  {admin && (
                    <TableCell align="right">
                      {r.values.status === 'pending' && <Button size="small" variant="outlined" color="inherit" onClick={() => setAnswering(r)}>Answer</Button>}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}
      {answering && (
        <AnswerDialog
          request={answering}
          onClose={() => setAnswering(null)}
          onDone={(stillStopped) => {
            setAnswering(null);
            setNotice(stillStopped ? 'Given, but they are still stopped by another limit (a channel, an app, or a switch-off).' : null);
            reload();
          }}
        />
      )}
      {asking && <RequestDialog onClose={() => setAsking(false)} onDone={() => { setAsking(false); reload(); }} />}
    </Stack>
  );
}
