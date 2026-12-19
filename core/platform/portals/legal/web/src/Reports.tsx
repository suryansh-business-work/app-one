/**
 * Reported content: posts, comments, photos and listings people say should not be there, from the organization's app,
 * its public form or the team. A report shows what the content said then, who else reported it and how often its
 * owner had content taken down. Any member looks at it and writes notes; owners and admins take it down or keep it,
 * which answers every report about the same content, and write to the reporter or the owner. `?open=<id>` opens one.
 */
import { Card, check, FormDialog, formatDateTime, KeyValues, LogView, notifySuccess, StatusChip, useApi, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import Link from '@mui/material/Link';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { api, str, type ReportDetail, type Verdict } from './api.ts';
import { Loading, OptionField, Problem, toneOf, useDraft, useLabel, useManager, useModule, useOpened } from './common.tsx';
import { mailSchema, reportNoteSchema, reportSchema, verdictSchema } from './schemas.ts';

export function Reports({ title }: Readonly<{ title: string }>) {
  const module = useModule('reports');
  const [adding, setAdding] = useState(false);
  const { opened, problem, open } = useOpened('reports');
  const [reloadKey, setReloadKey] = useState(0);
  const refresh = () => setReloadKey((k) => k + 1);
  return (
    <Stack spacing={2}>
      <Typography variant="h1">{title}</Typography>
      {problem && <Problem error={problem} />}
      <LogView
        module={module}
        tabs={{ field: 'status', all: 'All reports' }}
        filters={['reason', 'contentKind', 'raisedVia']}
        columns={['title', 'reportNo', 'contentKind', 'reason', 'ownerName', 'reporterName', 'raisedVia', 'status']}
        tone={toneOf}
        reloadKey={reloadKey}
        onOpen={open}
        empty="Nobody reported anything yet."
        actions={<Button variant="contained" color="inherit" onClick={() => setAdding(true)}>Report content</Button>}
      />
      {adding && <ReportForm onClose={() => setAdding(false)} onSaved={(r) => { setAdding(false); refresh(); open(r); }} />}
      {opened && <ReportDialog key={opened.id} id={opened.id} title={str(opened.values.title)} onClose={() => open(null)} onChanged={refresh} />}
    </Stack>
  );
}

const BLANK = {
  contentKind: 'post', contentUrl: '', contentId: '', contentText: '', contentImage: '', ownerName: '', ownerEmail: '', ownerId: '',
  reason: '', details: '', reporterName: '', reporterEmail: '',
};

/** A report that reached the team some other way: a call, a letter, or something they saw themselves. */
export function ReportForm({ onClose, onSaved }: Readonly<{ onClose: () => void; onSaved: (r: PortalRecord) => void }>) {
  const { org } = usePortal();
  const { draft, errors, setErrors, put, text } = useDraft(BLANK);
  return (
    <FormDialog
      title="Report content" submitLabel="Report" maxWidth="md" onClose={onClose} onFieldErrors={setErrors}
      description="Somebody else’s report that reached you by phone or letter, or something you saw yourself."
      onSubmit={async () => {
        const checked = check(reportSchema, draft);
        setErrors(checked.errors);
        if (checked.ok) onSaved(await api.createReport(org.slug, checked.value));
      }}
    >
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        <OptionField module="reports" field="contentKind" value={draft.contentKind} onChange={(v) => put('contentKind', v)} />
        <OptionField module="reports" field="reason" value={draft.reason} onChange={(v) => put('reason', v)} error={errors.reason} />
      </Stack>
      {text('contentUrl', 'Address of the content', { size: 'small' })}
      {text('contentId', 'Content ID', { size: 'small', helperText: 'Its id in your app, when you know it.' })}
      {text('contentText', 'What it says', { size: 'small', multiline: true, minRows: 2 })}
      {text('contentImage', 'Address of a picture of it', { size: 'small' })}
      {text('details', 'What is wrong with it', { size: 'small', multiline: true, minRows: 2 })}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {text('ownerName', 'Whose content it is', { size: 'small' })}
        {text('ownerEmail', 'Their email', { size: 'small' })}
        {text('ownerId', 'Their account', { size: 'small' })}
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
        {text('reporterName', 'Who reported it', { size: 'small' })}
        {text('reporterEmail', 'Reporter’s email', { size: 'small', helperText: 'They get the number of the report.' })}
      </Stack>
    </FormDialog>
  );
}

const HAPPENED: Record<string, string> = {
  noted: 'Note', 'in-review': 'Review started', received: 'Back in the queue', 'taken-down': 'Taken down', dismissed: 'Kept',
  'mail-reporter': 'Email to the reporter', 'mail-owner': 'Email to the owner',
};
const person = (name: unknown, email: unknown, account: unknown) => [str(name), str(email), str(account)].filter(Boolean).join(' · ') || '—';
type Asked = 'note' | 'verdict' | 'reporter' | 'owner';

/** What was reported, as it was then. */
function Content({ report }: Readonly<{ report: PortalRecord }>) {
  const v = report.values;
  return (
    <Card title="The content">
      <Stack spacing={1.5}>
        {str(v.contentText) && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{str(v.contentText)}</Typography>}
        {str(v.contentImage) && <Box component="img" src={str(v.contentImage)} alt="What was reported" loading="lazy" referrerPolicy="no-referrer" sx={{ maxWidth: '100%', maxHeight: 320, objectFit: 'contain', alignSelf: 'flex-start' }} />}
        {str(v.contentUrl) && <Link href={str(v.contentUrl)} target="_blank" rel="noreferrer nofollow" variant="body2" sx={{ overflowWrap: 'anywhere' }}>{str(v.contentUrl)}</Link>}
        {!str(v.contentText) && !str(v.contentImage) && !str(v.contentUrl) && <Typography variant="body2" color="text.secondary">Only its id is known: {str(v.contentId)}</Typography>}
      </Stack>
    </Card>
  );
}

export function ReportDialog({ id, title, onClose, onChanged }: Readonly<{ id: string; title: string; onClose: () => void; onChanged: () => void }>) {
  const { org } = usePortal();
  const manager = useManager();
  const detail = useApi<ReportDetail>(api.reportDetail(org.slug, id));
  const [asked, setAsked] = useState<Asked | null>(null);
  const status = useLabel('reports', 'status');
  const kind = useLabel('reports', 'contentKind');
  const reason = useLabel('reports', 'reason');
  const via = useLabel('reports', 'raisedVia');
  const d = detail.data;
  const changed = (say: string) => {
    setAsked(null);
    detail.reload();
    onChanged();
    notifySuccess(say);
  };
  const v = d?.report.values ?? {};
  const decided = v.status === 'taken-down' || v.status === 'dismissed';
  const looking = v.status === 'in-review';

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="md" aria-labelledby="report-title">
      <DialogTitle id="report-title" sx={{ overflowWrap: 'anywhere' }}>{title}</DialogTitle>
      <DialogContent dividers>
        {!d && !detail.error && <Loading />}
        {detail.error && <Problem error={detail.error} retry={detail.reload} />}
        {d && (
          <Stack spacing={2}>
            <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
              <StatusChip label={status(v.status)} tone={toneOf('status', str(v.status))} />
              {d.sameCount > 0 && <StatusChip label={`${d.sameCount + 1} reports about it`} tone="warn" />}
            </Stack>
            <Content report={d.report} />
            <KeyValues
              items={[
                ['Report', str(v.reportNo)],
                ['Reported', `${formatDateTime(d.report.createdAt)} · ${via(v.raisedVia)}`],
                ['Kind', kind(v.contentKind)],
                ['Reason', reason(v.reason)],
                ['Details', str(v.details) || '—'],
                ['Reported by', person(v.reporterName, v.reporterEmail, v.reporterId)],
                ['Whose content', person(v.ownerName, v.ownerEmail, v.ownerId)],
              ]}
            />
            {d.ownerTakenDown > 0 && <Alert severity="warning">Content of this owner that is taken down: {d.ownerTakenDown}.</Alert>}
            {decided && (
              <Alert severity={v.status === 'dismissed' ? 'success' : 'warning'}>
                {status(v.status)} · {str(v.decidedBy)} · {formatDateTime(str(v.decidedAt))}{str(v.note) && `: ${str(v.note)}`}
              </Alert>
            )}
            {d.same.length > 0 && (
              <Card title="Others who reported it">
                {d.same.map((s) => (
                  <Typography key={s.id} variant="body2" sx={{ py: 0.5, overflowWrap: 'anywhere' }}>
                    {[s.reportNo, s.reporterName, reason(s.reason), s.details, status(s.status)].filter(Boolean).join(' · ')}
                  </Typography>
                ))}
                {d.sameCount > d.same.length && <Typography variant="caption" color="text.secondary">And {d.sameCount - d.same.length} more.</Typography>}
              </Card>
            )}
            {d.history.length > 0 && (
              <Card title="History">
                {d.history.map((h) => (
                  <Box key={`${h.at}${h.action}${h.note}`} sx={{ py: 0.75 }}>
                    <Typography variant="body2">{HAPPENED[h.action] ?? h.action} · {h.by} · {formatDateTime(h.at)}</Typography>
                    {h.note && <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{h.note}</Typography>}
                  </Box>
                ))}
              </Card>
            )}
            {!manager && <Typography variant="caption" color="text.secondary">Only owners and admins take content down, keep it, or write to people.</Typography>}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap' }}>
        {d && manager && str(v.reporterEmail) && <Button color="inherit" onClick={() => setAsked('reporter')}>Email the reporter</Button>}
        {d && manager && str(v.ownerEmail) && <Button color="inherit" onClick={() => setAsked('owner')}>Email the owner</Button>}
        {d && <Button color="inherit" onClick={() => setAsked('note')}>{decided ? 'Add a note' : looking ? 'Note or put back' : 'Review'}</Button>}
        {d && manager && <Button variant="contained" color="inherit" onClick={() => setAsked('verdict')}>{decided ? 'Change verdict' : 'Decide'}</Button>}
        <Button color="inherit" onClick={onClose}>Close</Button>
      </DialogActions>
      {d && asked === 'note' && <NoteDialog report={d.report} open={!decided} onClose={() => setAsked(null)} onDone={() => changed('Written down.')} />}
      {d && asked === 'verdict' && <VerdictDialog report={d.report} onClose={() => setAsked(null)} onDone={(closed) => changed(closed === 1 ? 'Decided.' : `Decided. It answers ${closed} reports.`)} />}
      {d && (asked === 'reporter' || asked === 'owner') && <MailDialog report={d.report} to={asked} onClose={() => setAsked(null)} onDone={() => changed('The email is on its way.')} />}
    </Dialog>
  );
}

/** A note for the history; an open report can be taken into review or put back with it. */
function NoteDialog({ report, open, onClose, onDone }: Readonly<{ report: PortalRecord; open: boolean; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const looking = report.values.status === 'in-review';
  const { draft, errors, setErrors, put, text } = useDraft({ note: '', move: open && !looking });
  return (
    <FormDialog
      title="Review" submitLabel="Save" onClose={onClose} onFieldErrors={setErrors}
      description="Notes are for the team. Nobody is emailed."
      onSubmit={async () => {
        const checked = check(reportNoteSchema, draft);
        setErrors(checked.errors);
        if (!checked.ok) return;
        await api.reviewReport(org.slug, report.id, { note: checked.value.note, looking: draft.move ? !looking : null });
        onDone();
      }}
    >
      {open && (
        <FormControlLabel
          control={<Switch checked={draft.move} onChange={(e) => put('move', e.target.checked)} />}
          label={looking ? 'Put it back in the queue' : 'I am looking at it'}
        />
      )}
      {text('note', 'Note', { multiline: true, minRows: 3 })}
    </FormDialog>
  );
}

export function VerdictDialog({ report, onClose, onDone }: Readonly<{ report: PortalRecord; onClose: () => void; onDone: (closed: number) => void }>) {
  const { org } = usePortal();
  const v = report.values;
  const was = v.status === 'taken-down' ? 'take-down' : v.status === 'dismissed' ? 'keep' : null;
  const [verdict, setVerdict] = useState<Verdict | null>(was && (was === 'keep' ? 'take-down' : 'keep'));
  const { draft, errors, setErrors, put, text } = useDraft({ note: '', message: '', tellReporters: true, tellOwner: true });
  // The owner hears of content that goes down or comes back, not of a report that changed nothing.
  const owner = str(v.ownerEmail) && (verdict === 'take-down' || was === 'take-down');
  const tell = (key: 'tellReporters' | 'tellOwner', label: string) => (
    <FormControlLabel control={<Switch checked={draft[key]} onChange={(e) => put(key, e.target.checked)} />} label={label} />
  );
  return (
    <FormDialog
      title={was ? 'Change the verdict' : 'Decide'} submitLabel={verdict === 'take-down' ? 'Take it down' : 'Keep it'} danger={verdict === 'take-down'}
      description="It answers every report about the same content. Your app hears it and takes the content down or puts it back."
      onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(verdictSchema, { verdict: verdict ?? '', note: draft.note, message: draft.message });
        setErrors(checked.errors);
        if (!checked.ok) return;
        onDone((await api.decideReport(org.slug, report.id, { ...checked.value, tellReporters: draft.tellReporters, tellOwner: Boolean(owner) && draft.tellOwner })).closed);
      }}
    >
      <Box>
        <RadioGroup value={verdict} onChange={(e) => setVerdict(e.target.value as Verdict)} aria-label="Verdict">
          <FormControlLabel value="take-down" control={<Radio />} label="Take it down" disabled={was === 'take-down'} />
          <FormControlLabel value="keep" control={<Radio />} label="Keep it: it looks fine" disabled={was === 'keep'} />
        </RadioGroup>
        {errors.verdict && <FormHelperText error>{errors.verdict}</FormHelperText>}
      </Box>
      {text('note', 'Why (for the team)', { multiline: true, minRows: 2 })}
      <Stack>
        {tell('tellReporters', 'Email the people who reported it')}
        {owner && tell('tellOwner', 'Email the owner')}
      </Stack>
      {text('message', 'Message in those emails (optional)', { multiline: true, minRows: 2 })}
    </FormDialog>
  );
}

function MailDialog({ report, to, onClose, onDone }: Readonly<{ report: PortalRecord; to: 'reporter' | 'owner'; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const { draft, setErrors, text } = useDraft({ subject: '', message: '' });
  return (
    <FormDialog
      title={`Email the ${to}`} submitLabel="Send" busyLabel="Sending…" onClose={onClose} onFieldErrors={setErrors}
      description={`To ${str(report.values[`${to}Email`])}. ${to === 'owner' ? 'They are not told who reported it.' : 'The number of the report is added.'}`}
      onSubmit={async () => {
        const checked = check(mailSchema, draft);
        setErrors(checked.errors);
        if (!checked.ok) return;
        await api.mailAboutReport(org.slug, report.id, { to, ...checked.value });
        onDone();
      }}
    >
      {text('subject', 'Subject')}
      {text('message', 'Message', { multiline: true, minRows: 5 })}
    </FormDialog>
  );
}
