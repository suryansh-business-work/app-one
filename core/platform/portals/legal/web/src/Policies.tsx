/**
 * Policies (and consent forms, which are policies of the consent category): their wording, where they are published
 * and whether people must accept them. Every change of wording keeps the old one; when a published policy changes,
 * everyone who accepted it can be told.
 */
import { check, FormDialog, formatDateTime, LogView, plainTextOf, useApi, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { AcceptanceForm } from './AcceptanceLog.tsx';
import { api, num, str, type PolicyHistory, type Reach } from './api.ts';
import { Confirm, Empty, Loading, OptionField, Problem, toneOf, useManager, useModule, useOpened } from './common.tsx';
import { consentSchema, POLICY_TYPES, policySchema, slugify } from './schemas.ts';
import { SigningCard } from './Signing.tsx';
import { toHtml, WordingField, WordingView } from './wording.tsx';

export function Policies({ title, consent = false }: Readonly<{ title: string; consent?: boolean }>) {
  const module = useModule('policies');
  const [creating, setCreating] = useState(false);
  const { opened, problem, open } = useOpened('policies');
  const close = () => { setCreating(false); open(null); };
  const [recording, setRecording] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const noun = consent ? 'consent form' : 'policy';

  return (
    <Stack spacing={2}>
      <Typography variant="h1">{title}</Typography>
      {consent && (
        <Typography variant="body2" color="text.secondary">
          The wording people agree to when they give consent. Each consent is recorded with the exact wording and the name it was signed with.
        </Typography>
      )}
      {problem && <Problem error={problem} />}
      <LogView
        module={module}
        pinned={consent ? { category: 'consent' } : {}}
        tabs={{ field: 'status', all: 'All' }}
        filters={consent ? [] : ['category']}
        columns={['title', 'policyNo', 'slug', 'category', 'status', 'effectiveDate', 'requiresAcceptance']}
        tone={toneOf}
        reloadKey={reloadKey}
        onOpen={open}
        empty={consent ? 'No consent forms yet.' : 'No policies yet.'}
        actions={(
          <Stack direction="row" spacing={1}>
            {consent && <Button color="inherit" onClick={() => setRecording(true)}>Record consent</Button>}
            <Button variant="contained" color="inherit" onClick={() => setCreating(true)}>{`New ${noun}`}</Button>
          </Stack>
        )}
      />
      {(creating || opened) && (
        <PolicyForm
          key={opened?.id ?? 'new'}
          policy={opened}
          consent={consent}
          onClose={close}
          onSaved={() => { close(); setReloadKey((k) => k + 1); }}
        />
      )}
      {recording && <AcceptanceForm consent onClose={() => setRecording(false)} onSaved={() => setRecording(false)} />}
    </Stack>
  );
}

type Draft = {
  title: string; slug: string; category: string; policyType: string; revision: string; status: string; requiresAcceptance: boolean;
  sortOrder: string; effectiveDate: string; nextReview: string; owner: string; url: string; content: string;
};

const draftOf = (p: PortalRecord | null, consent: boolean): Draft => ({
  title: str(p?.values.title),
  slug: str(p?.values.slug),
  category: str(p?.values.category) || (consent ? 'consent' : 'other'),
  policyType: str(p?.values.policyType),
  revision: str(p?.values.revision),
  status: str(p?.values.status) || 'draft',
  requiresAcceptance: p ? p.values.requiresAcceptance !== false : true,
  sortOrder: num(p?.values.sortOrder)?.toString() ?? '0',
  effectiveDate: str(p?.values.effectiveDate),
  nextReview: str(p?.values.nextReview),
  owner: str(p?.values.owner),
  url: str(p?.values.url),
  content: str(p?.values.content),
});

/** Who a change notice would reach, and whether this wording was already announced. */
function NotifyField({ policy, notify, summary, onNotify, onSummary }: Readonly<{
  policy: PortalRecord; notify: boolean; summary: string; onNotify: (v: boolean) => void; onSummary: (v: string) => void;
}>) {
  const { org } = usePortal();
  const reach = useApi<Reach>(api.reach(org.slug, policy.id));
  const count = reach.data?.count ?? 0;
  return (
    <Stack spacing={1} sx={{ p: 1.5, border: 1, borderColor: 'divider', borderRadius: 1 }}>
      <FormControlLabel
        control={<Switch checked={notify} onChange={(e) => onNotify(e.target.checked)} disabled={count === 0} />}
        label="Tell everyone who accepted this policy about the change"
      />
      <Typography variant="caption" color="text.secondary">
        {reach.loading && !reach.data ? 'Counting who accepted it…' : `${count} ${count === 1 ? 'person has' : 'people have'} accepted this policy.`}
      </Typography>
      {notify && <TextField label="What changed" value={summary} onChange={(e) => onSummary(e.target.value)} size="small" fullWidth multiline minRows={2} helperText="A short summary for the notice (optional)." />}
    </Stack>
  );
}

export function PolicyForm({ policy, consent, onClose, onSaved }: Readonly<{ policy: PortalRecord | null; consent: boolean; onClose: () => void; onSaved: () => void }>) {
  const { org } = usePortal();
  const manager = useManager();
  const [draft, setDraft] = useState<Draft>(() => draftOf(policy, consent));
  const [slugTouched, setSlugTouched] = useState(Boolean(policy));
  const [notify, setNotify] = useState(false);
  const [summary, setSummary] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [view, setView] = useState<'history' | 'notice' | 'people' | 'delete' | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const set = (key: keyof Draft) => (e: { target: { value: string } }) =>
    setDraft((d) => ({ ...d, [key]: e.target.value, ...(key === 'title' && !slugTouched ? { slug: slugify(e.target.value) } : {}) }));
  const text = (key: keyof Draft, label: string, extra: object = {}) => (
    <TextField label={label} value={draft[key] as string} onChange={set(key)} error={Boolean(errors[key])} helperText={errors[key]} size="small" fullWidth {...extra} />
  );
  const day = { type: 'date', slotProps: { inputLabel: { shrink: true } } };
  const reworded = policy !== null && draft.content !== str(policy.values.content);
  const noun = consent ? 'consent form' : 'policy';

  return (
    <>
    <FormDialog
      title={policy ? `Edit ${noun}` : `New ${noun}`}
      description={policy ? `${str(policy.values.policyNo)} · last edited by ${str(policy.values.editedBy) || policy.updatedBy}` : undefined}
      submitLabel={policy ? 'Save' : `Create ${noun}`}
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(policySchema, draft);
        const found: Record<string, string> = checked.ok ? {} : { ...checked.errors };
        if (draft.category === 'consent') {
          const c = check(consentSchema, { ...draft, content: plainTextOf(toHtml(draft.content)) });
          if (!c.ok) Object.assign(found, c.errors);
        }
        if (!checked.ok || Object.keys(found).length) return { fields: found };
        setErrors({});
        const v = checked.value;
        const body = { ...v, sortOrder: v.sortOrder ? Number(v.sortOrder) : 0, notify: notify && reworded, notifySummary: summary, version: policy?.version };
        if (policy) await api.editPolicy(org.slug, policy.id, body);
        else await api.createPolicy(org.slug, body);
        onSaved();
      }}
    >
      {policy && (
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
          <Button size="small" color="inherit" onClick={() => setView('history')}>Version history ({(num(policy.values.versionCount) ?? 0) + 1})</Button>
          {manager && policy.values.status === 'published' && <Button size="small" color="inherit" onClick={() => setView('notice')}>Send change notice</Button>}
          <Button color="inherit" onClick={() => setView('people')}>Asked to accept</Button>
          <Button color="inherit" component="a" href={api.pdf(org.slug, 'policies', policy.id)}>PDF</Button>
          {manager && <Button color="error" onClick={() => setView('delete')}>Delete</Button>}
        </Stack>
      )}
      {done && <Alert severity="success">{done}</Alert>}
      {text('title', 'Title')}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <TextField
          label="Slug" value={draft.slug} size="small" fullWidth error={Boolean(errors.slug)}
          helperText={errors.slug ?? 'The address of the policy: lowercase words joined by hyphens.'}
          onChange={(e) => { setSlugTouched(true); setDraft((d) => ({ ...d, slug: e.target.value })); }}
        />
        {!consent && <OptionField module="policies" field="category" value={draft.category} onChange={(v) => setDraft((d) => ({ ...d, category: v }))} error={errors.category} />}
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <OptionField module="policies" field="status" value={draft.status} onChange={(v) => setDraft((d) => ({ ...d, status: v }))} error={errors.status} />
        <Autocomplete
          freeSolo fullWidth options={POLICY_TYPES} inputValue={draft.policyType}
          onInputChange={(_, policyType) => setDraft((d) => ({ ...d, policyType }))}
          renderInput={(params) => <TextField {...params} label="Type" />}
        />
        {text('revision', 'Revision')}
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {text('effectiveDate', 'Effective date', day)}
        {text('nextReview', 'Next review', day)}
        {text('sortOrder', 'Order', { type: 'number' })}
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {text('owner', 'Owner')}
        {text('url', 'Published at (link)')}
      </Stack>
      <FormControlLabel
        control={<Switch checked={draft.requiresAcceptance} onChange={(e) => setDraft((d) => ({ ...d, requiresAcceptance: e.target.checked }))} />}
        label="People must accept it"
      />
      <WordingField label={consent ? 'Consent text' : 'Content'} value={draft.content} onChange={(content) => setDraft((d) => ({ ...d, content }))} error={errors.content} />
      {policy && reworded && manager && draft.status === 'published' && (
        <NotifyField policy={policy} notify={notify} summary={summary} onNotify={setNotify} onSummary={setSummary} />
      )}
    </FormDialog>
      {view === 'people' && policy && (
        <Dialog open onClose={() => setView(null)} fullWidth maxWidth="md" aria-labelledby="people-title">
          <DialogTitle id="people-title">{str(policy.values.title)}</DialogTitle>
          <DialogContent dividers><SigningCard module="policies" record={policy} onChanged={() => {}} /></DialogContent>
          <DialogActions><Button color="inherit" onClick={() => setView(null)}>Close</Button></DialogActions>
        </Dialog>
      )}
      {view === 'delete' && policy && (
        <Confirm
          title={`Delete ${noun}?`} confirmLabel="Delete" danger onClose={() => setView(null)}
          onConfirm={async () => {
            await api.remove(org.slug, 'policies', policy);
            onSaved();
          }}
        >
          “{str(policy.values.title)}” is taken down and nobody can accept it any more. Who accepted it stays on record.
        </Confirm>
      )}
      {view === 'history' && policy && <VersionsDialog policy={policy} onClose={() => setView(null)} />}
      {view === 'notice' && policy && (
        <NoticeDialog policy={policy} onClose={() => setView(null)} onSent={(n) => { setView(null); setDone(`Change notice queued for ${n} ${n === 1 ? 'person' : 'people'}.`); }} />
      )}
    </>
  );
}

/** Every wording the policy has had, newest first. */
export function VersionsDialog({ policy, onClose }: Readonly<{ policy: PortalRecord; onClose: () => void }>) {
  const { org } = usePortal();
  const history = useApi<PolicyHistory>(api.policyVersions(org.slug, policy.id));
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="versions-title">
      <DialogTitle id="versions-title">Versions of “{str(policy.values.title)}”</DialogTitle>
      <DialogContent dividers>
        {history.loading && !history.data && <Loading />}
        {history.error && <Problem error={history.error} retry={history.reload} />}
        {history.data?.items.length === 0 && <Empty>No versions yet.</Empty>}
        {history.data?.items.map((w) => (
          <Box key={w.id + w.versionNo} sx={{ py: 1.5, borderTop: 1, borderColor: 'divider' }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              Version {w.versionNo}{w.isCurrent ? ' (current)' : ''} · {formatDateTime(w.createdAt)} · {w.editedBy || 'unknown author'}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{w.contentHash.slice(0, 12)}</Typography>
            <Box tabIndex={0} role="group" aria-label={`Version ${w.versionNo}`} sx={{ maxHeight: 200, overflow: 'auto' }}><WordingView content={w.content} empty="—" /></Box>
          </Box>
        ))}
      </DialogContent>
      <DialogActions><Button color="inherit" onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}

/** Tell everyone who accepted the policy about its current wording. */
export function NoticeDialog({ policy, onClose, onSent }: Readonly<{ policy: PortalRecord; onClose: () => void; onSent: (n: number) => void }>) {
  const { org } = usePortal();
  const reach = useApi<Reach>(api.reach(org.slug, policy.id));
  const [summary, setSummary] = useState('');
  const count = reach.data?.count ?? 0;
  return (
    <Confirm title="Send change notice?" confirmLabel="Send notice" onClose={onClose} onConfirm={async () => onSent((await api.notify(org.slug, policy.id, summary)).notified)}>
      <Typography variant="body2">
        {reach.data?.alreadyNotified
          ? 'Everyone who accepted this policy has already been told about this wording.'
          : `A notice about “${str(policy.values.title)}” goes to the ${count} ${count === 1 ? 'person' : 'people'} who accepted it.`}
      </Typography>
      <TextField label="What changed" value={summary} onChange={(e) => setSummary(e.target.value)} size="small" fullWidth multiline minRows={2} sx={{ mt: 1.5 }} />
    </Confirm>
  );
}

export function Consents({ title }: Readonly<{ title: string }>) {
  return <Policies title={title} consent />;
}
