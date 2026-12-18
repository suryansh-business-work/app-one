/**
 * Who signs a document or contract, or accepts a policy: asking people by email, what each one did and the evidence
 * of it, reminders, taking someone off, stopping, and sending the signed copy on.
 */
import {
  Card, errorMessage, fileUrl, FormDialog, formatDate, formatDateTime, KeyValues, notifySuccess, recordApi, RepeatingRows, request, StatusChip, uploadFile, useApi, usePortal,
  type FileValue, type PortalRecord,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { api, isSigned, num, str, type Person, type Signable, type Standing } from './api.ts';
import { Confirm, Empty, FilePick, Loading, Problem, toneOf, useDraft, useLabel, useManager } from './common.tsx';

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
const when = (value: unknown) => (str(value) ? formatDateTime(str(value)) : '—');
const day = (value: unknown) => formatDate(str(value).slice(0, 10));
/** "a@x.com, b@x.com" over any number of lines. */
export const addresses = (text: string): string[] => text.split(/[\s,;]+/).filter(Boolean);

type Target = Readonly<{ module: Signable; record: PortalRecord; onClose: () => void }>;

/** The record as it is now; the one already here when it cannot be read. */
export const fresh = (org: string, module: string, record: PortalRecord): Promise<PortalRecord> =>
  request<PortalRecord>(recordApi(org, module, record.id)).catch(() => record);

const nobody = (): Person => ({ name: '', email: '', designation: '' });

/** Asks people to sign (a name and a role each), or to accept a policy (addresses, or everyone here). */
export function AskDialog({ module, record, expiryDays, onClose, onAsked }: Target & Readonly<{ expiryDays: number; onAsked: (record: PortalRecord) => void }>) {
  const { org } = usePortal();
  const policy = module === 'policies';
  const { draft, errors, setErrors, put, text } = useDraft({ rows: [nobody()], list: '', everyone: false, message: '', days: String(expiryDays) });
  const wrongPeople = Object.entries(errors).find(([k]) => k.startsWith('people'))?.[1];
  return (
    <FormDialog
      title={policy ? 'Ask people to accept' : 'Ask for signatures'}
      description={policy
        ? `Each person gets an email with a link of their own to read and accept “${str(record.values.title)}”. Whoever accepted this wording is left out.`
        : 'Each person gets an email with a link of their own to read and sign. The wording cannot change until they signed or you stop signing.'}
      submitLabel="Send"
      busyLabel="Sending…"
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        const asked = policy ? addresses(draft.list).map((email) => ({ email })) : draft.rows;
        const days = draft.days.trim() ? { expiresInDays: Math.round(Number(draft.days)) } : {};
        const sent = await api.ask(org.slug, module, record.id, { people: asked, everyone: draft.everyone, message: draft.message, ...days });
        notifySuccess(`Asked ${people(sent.asked)}.${sent.skipped ? ` ${people(sent.skipped)} had accepted or been asked already.` : ''}`);
        onAsked(sent.record);
      }}
    >
      {policy ? (
        <>
          <FormControlLabel control={<Switch checked={draft.everyone} onChange={(e) => put('everyone', e.target.checked)} />} label={`Everyone in ${org.name}`} />
          <TextField
            label="Email addresses" value={draft.list} onChange={(e) => put('list', e.target.value)} fullWidth multiline minRows={3}
            error={Boolean(wrongPeople)} helperText={wrongPeople ?? 'One on each line. They do not need an account.'}
          />
        </>
      ) : (
        <RepeatingRows<Person>
          label="Signer" prefix="people" rows={draft.rows} onChange={(rows) => put('rows', rows)} newRow={nobody} min={1} max={10}
          errors={errors} error={errors.people} addLabel="Add a signer"
          renderRow={(row, { set, errors: wrong }) => (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <TextField label="Name" value={row.name} onChange={(e) => set('name', e.target.value)} error={Boolean(wrong.name)} helperText={wrong.name} fullWidth />
              <TextField label="Email" type="email" value={row.email} onChange={(e) => set('email', e.target.value)} error={Boolean(wrong.email)} helperText={wrong.email} fullWidth />
              <TextField label="Signs as" value={row.designation} onChange={(e) => set('designation', e.target.value)} placeholder="Director" fullWidth />
            </Stack>
          )}
        />
      )}
      {text('message', 'Message', { multiline: true, minRows: 2, helperText: 'A few words for the email (optional).' })}
      <TextField
        label="Days to answer" type="number" value={draft.days} onChange={(e) => put('days', e.target.value)}
        error={Boolean(errors.expiresInDays)} helperText={errors.expiresInDays} sx={{ maxWidth: 200 }}
      />
    </FormDialog>
  );
}

/** Emails the signed record, with its PDF, to anyone. */
export function ShareDialog({ module, record, onClose }: Target) {
  const { org } = usePortal();
  const { draft, setErrors, text } = useDraft({ to: '', message: '' });
  return (
    <FormDialog
      title="Send the signed copy"
      description="They get a link to read it and to download the PDF with every signature. It works for a year."
      submitLabel="Send"
      busyLabel="Sending…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        const { sent } = await api.share(org.slug, module, record.id, { to: addresses(draft.to), message: draft.message });
        notifySuccess(`Sent to ${people(sent)}.`);
        onClose();
      }}
    >
      {text('to', 'Email addresses', { multiline: true, minRows: 2, helperText: 'Up to 10, one on each line.' })}
      {text('message', 'Message', { multiline: true, minRows: 2 })}
    </FormDialog>
  );
}

/** When, how and from where somebody answered. */
export function Evidence({ request: r }: Readonly<{ request: PortalRecord }>) {
  const method = useLabel('signature-requests', 'method');
  const v = r.values;
  return (
    <KeyValues
      items={[
        ['Asked', `${when(v.sentAt)} by ${r.createdBy}`],
        ['First opened', when(v.openedAt)],
        ['Answered', when(v.closedAt)],
        ['Signed as', str(v.signedName)],
        ['How', method(v.method)],
        ['Address it came from', str(v.ip)],
        ['Browser', str(v.userAgent)],
        ['Wording fingerprint', str(v.wordingHash)],
        ['Reminders', String(num(v.reminders) ?? 0)],
        ['Answer by', when(v.expiresAt)],
      ]}
    />
  );
}

export const WAITING = ['sent', 'opened'];

/** Reminds the person of a request or takes them off it. */
export function RequestActions({ request: r, onChanged }: Readonly<{ request: PortalRecord; onChanged: () => void }>) {
  const { org } = usePortal();
  const [cancelling, setCancelling] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const status = str(r.values.status);
  const who = str(r.values.signerEmail);
  if (status === 'signed' || status === 'cancelled') return null;
  const remind = async () => {
    setProblem(null);
    try {
      await api.remind(org.slug, r.id);
      notifySuccess(`Reminded ${who}.`);
      onChanged();
    } catch (e) {
      setProblem(errorMessage(e));
    }
  };
  return (
    <Box>
      {status !== 'declined' && <Button color="inherit" onClick={() => void remind()} aria-label={`Remind ${who}`}>Remind</Button>}
      <Button color="inherit" onClick={() => setCancelling(true)} aria-label={`Take off ${who}`}>Take off</Button>
      {problem && <Alert severity="error">{problem}</Alert>}
      {cancelling && (
        <Confirm
          title="Take this person off?" confirmLabel="Take off" danger onClose={() => setCancelling(false)}
          onConfirm={async () => {
            await api.cancel(org.slug, r.id);
            setCancelling(false);
            onChanged();
          }}
        >
          {who} can no longer answer. When everyone else has signed, that completes it.
        </Confirm>
      )}
    </Box>
  );
}

function RequestRow({ request: r, onChanged }: Readonly<{ request: PortalRecord; onChanged: () => void }>) {
  const label = useLabel('signature-requests', 'status');
  const { status, signerName, signerEmail, designation, declineReason, closedAt, expiresAt } = r.values;
  const waiting = WAITING.includes(str(status));
  return (
    <Box component="li" sx={{ py: 1.5, borderTop: 1, borderColor: 'divider' }}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <Box sx={{ flexGrow: 1, minWidth: 200 }}>
          <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{str(signerName) || str(signerEmail)}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
            {[str(signerName) && str(signerEmail), str(designation), waiting ? `answer by ${day(expiresAt)}` : str(closedAt) && formatDateTime(str(closedAt))].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
        <StatusChip label={label(status)} tone={waiting ? 'warn' : toneOf('status', str(status))} />
        <RequestActions request={r} onChanged={onChanged} />
      </Stack>
      {str(declineReason) && <Typography variant="body2" sx={{ mt: 1 }}>Why: {str(declineReason)}</Typography>}
      <Box component="details" sx={{ mt: 1, '& > summary': { cursor: 'pointer', py: 0.5 } }}>
        <Typography component="summary" variant="body2" color="text.secondary">Evidence</Typography>
        <Box sx={{ pt: 1 }}><Evidence request={r} /></Box>
      </Box>
    </Box>
  );
}

/** The signing of one record. `onChanged` gets the record when signing changed it. */
export function SigningCard({ module, record, onChanged }: Readonly<{ module: Signable; record: PortalRecord; onChanged: (record: PortalRecord) => void }>) {
  const { org } = usePortal();
  const manager = useManager();
  const standing = useApi<Standing>(`${api.standing(org.slug, module, record.id)}?v=${record.version}`);
  const [dialog, setDialog] = useState<'ask' | 'share' | 'stop' | null>(null);
  const policy = module === 'policies';
  const signed = isSigned(record);
  const { reload } = standing;
  const changed = (next: PortalRecord) => { setDialog(null); onChanged(next); reload(); };
  const refresh = async () => changed(await fresh(org.slug, module, record));
  const s = standing.data;
  const asked = new Set(s?.requests.map((r) => str(r.values.signerEmail).toLowerCase()));
  const own = s?.signatories.filter((x) => !asked.has(x.email.toLowerCase())) ?? [];
  const open = s?.signatories.some((x) => !x.signedAt) ?? false;
  const mayAsk = !signed && (!policy || manager);

  return (
    <Card
      title={policy ? 'Asked to accept' : 'Signatures'}
      action={(
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {!policy && manager && open && <Button color="inherit" onClick={() => setDialog('stop')}>Stop signing</Button>}
          {signed && <Button color="inherit" onClick={() => setDialog('share')}>Send the copy</Button>}
          {mayAsk && <Button color="inherit" variant="outlined" onClick={() => setDialog('ask')}>{policy ? 'Ask people' : 'Ask to sign'}</Button>}
        </Stack>
      )}
    >
      {standing.loading && !s && <Loading />}
      {standing.error && <Problem error={standing.error} retry={reload} />}
      {s && own.length + s.requests.length === 0 && <Empty>{policy ? 'Nobody was asked by email yet.' : 'Nobody has signed or been asked yet.'}</Empty>}
      <Stack component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {own.map((x) => (
          <Box component="li" key={x.email} sx={{ py: 1.5, borderTop: 1, borderColor: 'divider' }}>
            <Typography variant="body2">{x.fullName} ({x.designation}, {x.initials}) — {x.signedAt ? `signed here ${formatDateTime(x.signedAt)}` : 'not signed yet'}</Typography>
          </Box>
        ))}
        {s?.requests.map((r) => <RequestRow key={r.id} request={r} onChanged={() => void refresh()} />)}
      </Stack>
      {dialog === 'ask' && <AskDialog module={module} record={record} expiryDays={s?.expiryDays ?? 30} onClose={() => setDialog(null)} onAsked={changed} />}
      {dialog === 'share' && <ShareDialog module={module} record={record} onClose={() => setDialog(null)} />}
      {dialog === 'stop' && (
        <Confirm
          title="Stop signing?" confirmLabel="Stop signing" danger onClose={() => setDialog(null)}
          onConfirm={async () => changed(await api.stopSigning(org.slug, module, record.id))}
        >
          Nobody can sign any more and the signatures so far are dropped. The wording can then be edited and sent again.
        </Confirm>
      )}
    </Card>
  );
}

const FILE_TYPES = '.pdf,.doc,.docx,image/*';

/** The file people sign when the wording lives in one: attached, replaced or taken off until somebody is asked. */
export function AttachmentLine({ module, record, locked, onChanged }: Readonly<{ module: Signable; record: PortalRecord; locked: boolean; onChanged: (record: PortalRecord) => void }>) {
  const { org } = usePortal();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const file = record.values.attachment as FileValue | null | undefined;
  const save = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setProblem(null);
    try {
      onChanged(await api.attach(org.slug, module, record, await work()));
    } catch (e) {
      setProblem(errorMessage(e));
    }
    setBusy(false);
  };
  return (
    <Stack spacing={1}>
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <Typography variant="subtitle2">File</Typography>
        {file ? <Link href={fileUrl(org.slug, file.id)} target="_blank" rel="noreferrer" variant="body2" sx={{ overflowWrap: 'anywhere' }}>{file.name}</Link> : <Typography variant="body2" color="text.secondary">None attached</Typography>}
        {!locked && (
          <FilePick
            label={file ? 'Replace' : 'Attach a file'} name="File to sign" accept={FILE_TYPES} disabled={busy}
            onPick={(picked) => void save(async () => (await uploadFile(org.slug, picked, { module, field: 'attachment' })).id)}
          />
        )}
        {!locked && file && <Button color="inherit" disabled={busy} onClick={() => void save(() => Promise.resolve(null))}>Take it off</Button>}
      </Stack>
      {problem && <Alert severity="error">{problem}</Alert>}
    </Stack>
  );
}
