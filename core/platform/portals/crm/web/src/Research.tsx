/**
 * Lead research: candidates someone found but has not added yet. A candidate is checked against the CRM for
 * duplicates, then added (when its quality score qualifies, or anyway) or rejected with a reason.
 */
import { check, FormDialog, listQuery, moduleApi, request, SectionHeader, StatusChip, useApi, usePortal, withQuery, type PortalRecord, type Tone } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { crmPath, promoteCandidate, rejectCandidate, str, type Duplicate } from './api.ts';
import { Empty, LeadTypeSelect, labelOf, Loading, Problem, useLeadTypes } from './common.tsx';
import { rejectSchema } from './schemas.ts';

const STATUS: Record<string, { label: string; tone: Tone }> = {
  new: { label: 'New', tone: 'info' },
  added: { label: 'Added', tone: 'good' },
  rejected: { label: 'Rejected', tone: 'neutral' },
  duplicate: { label: 'Duplicate', tone: 'warn' },
};

type List = { items: PortalRecord[]; total: number };

export function Research({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const types = useLeadTypes();
  const [status, setStatus] = useState('new');
  const list = useApi<List>(withQuery(moduleApi(org.slug, 'lead-research'), listQuery({ filters: { status }, pageSize: 100 })));
  const [adding, setAdding] = useState(false);
  const [rejecting, setRejecting] = useState<PortalRecord | null>(null);
  const [notice, setNotice] = useState<{ severity: 'success' | 'error'; text: string; force?: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const promote = async (c: PortalRecord, force = false) => {
    setBusy(c.id);
    setNotice(null);
    try {
      await promoteCandidate(org.slug, c.id, force);
      setNotice({ severity: 'success', text: 'Added to the CRM.' });
      list.reload();
    } catch (e) {
      const text = e instanceof Error ? e.message : 'Adding failed';
      setNotice({ severity: 'error', text, force: text.startsWith('Scored') ? c.id : undefined });
      list.reload();
    } finally {
      setBusy(null);
    }
  };

  const items = list.data?.items ?? [];
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Candidates waiting to be checked. Only ones that pass the lead quality score are added unless you add them anyway."
        actions={<Button variant="contained" color="inherit" onClick={() => setAdding(true)}>Add candidate</Button>}
      />
      <TextField select size="small" label="Status" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ maxWidth: 200 }}>
        <MenuItem value="">All</MenuItem>
        {Object.entries(STATUS).map(([k, s]) => <MenuItem key={k} value={k}>{s.label}</MenuItem>)}
      </TextField>
      {notice && (
        <Alert
          severity={notice.severity}
          onClose={() => setNotice(null)}
          action={notice.force ? <Button color="inherit" size="small" onClick={() => { const c = items.find((x) => x.id === notice.force); if (c) void promote(c, true); }}>Add anyway</Button> : undefined}
        >
          {notice.text}
        </Alert>
      )}
      {list.error && !list.data && <Problem error={list.error} retry={list.reload} />}
      {list.loading && !list.data && <Loading />}
      {list.data && items.length === 0 && <Empty>No candidates here.</Empty>}
      {items.length > 0 && (
        <Table size="small" aria-label="Candidates">
          <TableHead>
            <TableRow>
              <TableCell>Candidate</TableCell>
              <TableCell>Type</TableCell>
              <TableCell>Contact</TableCell>
              <TableCell>Status</TableCell>
              <TableCell align="right">Actions</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {items.map((c) => {
              const v = c.values;
              const s = STATUS[str(v.status)] ?? { label: str(v.status), tone: 'neutral' as Tone };
              return (
                <TableRow key={c.id}>
                  <TableCell>
                    <Typography variant="body2">{str(v.name)}</Typography>
                    <Typography variant="caption" color="text.secondary">{[str(v.company), str(v.city)].filter(Boolean).join(' · ')}</Typography>
                    {str(v.decisionNote) && <Typography variant="caption" component="div">{str(v.decisionNote)}</Typography>}
                  </TableCell>
                  <TableCell>{labelOf(types, str(v.leadType))}</TableCell>
                  <TableCell>{[str(v.email), str(v.phone), str(v.website)].filter(Boolean).join(' · ') || '—'}</TableCell>
                  <TableCell><StatusChip label={s.label} tone={s.tone} /></TableCell>
                  <TableCell align="right">
                    {v.status === 'new' && (
                      <Stack direction="row" sx={{ gap: 1, justifyContent: 'flex-end' }}>
                        <Button size="small" variant="outlined" color="inherit" disabled={busy === c.id} onClick={() => void promote(c)}>Add to CRM</Button>
                        <Button size="small" color="inherit" onClick={() => setRejecting(c)}>Reject</Button>
                      </Stack>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      {adding && <CandidateDialog onClose={() => setAdding(false)} onDone={() => { setAdding(false); list.reload(); }} />}
      {rejecting && (
        <RejectDialog
          name={str(rejecting.values.name)}
          onClose={() => setRejecting(null)}
          onSubmit={async (note) => {
            await rejectCandidate(org.slug, rejecting.id, note);
            setRejecting(null);
            list.reload();
          }}
        />
      )}
    </Stack>
  );
}

function RejectDialog({ name, onClose, onSubmit }: Readonly<{ name: string; onClose: () => void; onSubmit: (note: string) => Promise<void> }>) {
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`Reject ${name}?`}
      submitLabel="Reject"
      danger
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const c = check(rejectSchema, { note });
        if (!c.ok) return { fields: c.errors };
        await onSubmit(c.value.note.trim());
      }}
    >
      <TextField size="small" label="Reason (optional)" value={note} onChange={(e) => setNote(e.target.value)} error={Boolean(errors.note)} helperText={errors.note} multiline minRows={2} />
    </FormDialog>
  );
}

const EMPTY = { name: '', company: '', leadType: 'business', email: '', phone: '', website: '', socialProfile: '', city: '', sourceUrl: '', findings: '' };

/** A new candidate: checked for duplicates in the CRM before it is saved. */
export function CandidateDialog({ onClose, onDone }: Readonly<{ onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const field = (key: keyof typeof EMPTY, label: string, extra: object = {}) => (
    <TextField size="small" label={label} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} error={Boolean(errors[key])} helperText={errors[key]} {...extra} />
  );
  return (
    <FormDialog
      title="Add candidate"
      description="Where you found it and what you verified helps whoever adds it to the CRM."
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const fields: Record<string, string> = {};
        if (!draft.name.trim()) fields.name = 'Enter a name';
        if (!draft.email.trim() && !draft.phone.trim() && !draft.website.trim() && !draft.socialProfile.trim()) {
          fields.email = 'Add at least one way to reach them: email, phone, website or social profile';
        }
        if (Object.keys(fields).length) return { fields };
        const values = Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v.trim() || null]));
        const found = await request<{ duplicates: Duplicate[]; messages: string[] }>(`${crmPath(org.slug)}/duplicates`, { method: 'POST', body: { values } });
        if (found.messages.length > 0) throw new Error(found.messages[0]);
        setErrors({});
        await request(moduleApi(org.slug, 'lead-research'), { method: 'POST', body: { values: { ...values, status: 'new' } } });
        onDone();
      }}
    >
      {field('name', 'Name')}
      {field('company', 'Company (optional)')}
      <LeadTypeSelect value={draft.leadType} onChange={(leadType) => setDraft({ ...draft, leadType })} />
      {field('email', 'Email (optional)')}
      {field('phone', 'Phone (optional)')}
      {field('website', 'Website (optional)')}
      {field('socialProfile', 'Social profile (optional)')}
      {field('city', 'City (optional)')}
      {field('sourceUrl', 'Found on (link, optional)')}
      {field('findings', 'What you verified (optional)', { multiline: true, minRows: 2 })}
    </FormDialog>
  );
}
