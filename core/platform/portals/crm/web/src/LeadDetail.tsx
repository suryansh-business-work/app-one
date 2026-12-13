/**
 * One lead: who it is, where it stands in the pipeline (and moving it on), its quality score with the evidence
 * behind each item, its custom fields, reminders, calls, the call scripts and email templates for its type, and
 * the stage history.
 */
import { Card, check, formatDate, formatDateTime, FormDialog, KeyValues, moduleApi, request, StatusChip, useApi, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import LinearProgress from '@mui/material/LinearProgress';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import {
  customOf, leadPath, moveStage, recordEvidence, renderTemplate, runChecks, saveCustom, str,
  type CustomField, type Evidence, type ItemResult, type LeadDetail as Detail, type Rendered, type Stage,
} from './api.ts';
import { bandTone, Empty, labelOf, Loading, Problem, QualificationChip, StageChip, useLeadTypes } from './common.tsx';
import { evidenceSchema, reminderSchema } from './schemas.ts';

const EVIDENCE: Record<Evidence, { label: string; tone: 'good' | 'warn' | 'bad' }> = {
  verified: { label: 'Verified', tone: 'good' },
  pending: { label: 'Pending', tone: 'warn' },
  failed: { label: 'Failed', tone: 'bad' },
};

const LOST_REASONS = [
  ['price', 'Price'], ['competitor', 'Went with a competitor'], ['no-budget', 'No budget'], ['no-response', 'No response'],
  ['not-a-fit', 'Not a fit'], ['timing', 'Timing'], ['other', 'Other'],
] as const;

export function LeadDetail({ id, onBack }: Readonly<{ id: string; onBack: () => void }>) {
  const { org } = usePortal();
  const detail = useApi<Detail>(leadPath(org.slug, id));
  const types = useLeadTypes();
  const [moving, setMoving] = useState<Stage | null>(null);
  const [evidence, setEvidence] = useState<ItemResult | null>(null);
  const [editingCustom, setEditingCustom] = useState(false);
  const [addingReminder, setAddingReminder] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (detail.loading && !detail.data) return <Loading />;
  if (detail.error && !detail.data) return <Problem error={detail.error} retry={detail.reload} />;
  const d = detail.data!;
  const v = d.lead.values;
  const stageKey = str(v.pipelineStage);
  const current = d.stages.find((s) => s.key === stageKey);
  const score = d.quality.score;
  const custom = customOf(v.customFields);

  const move = async (stage: Stage, lostReason?: string) => {
    setProblem(null);
    await moveStage(org.slug, id, { stage: stage.key, version: d.lead.version, lostReason });
    detail.reload();
  };

  const check_ = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await runChecks(org.slug, id);
      detail.reload();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The checks failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Box>
        <Button color="inherit" size="small" onClick={onBack}>← Back to the pipeline</Button>
      </Box>
      <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Box sx={{ flexGrow: 1 }}>
          <Typography variant="h1" component="h2">{str(v.name)}</Typography>
          <Typography variant="body2" color="text.secondary">
            {[str(v.company), labelOf(types, str(v.leadType)), str(v.city)].filter(Boolean).join(' · ')}
          </Typography>
        </Box>
        {current ? <StageChip name={current.name} tone={current.tone} /> : <StatusChip label="Not in a stage" />}
        <QualificationChip value={v.qualification} />
      </Stack>
      {d.duplicates.length > 0 && (
        <Alert severity="warning">
          {d.duplicates.map((x) => `Same ${x.matched} as ${x.name}.`).join(' ')}
        </Alert>
      )}
      {problem && <Alert severity="error">{problem}</Alert>}

      <Card title="Pipeline stage">
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }} role="group" aria-label="Stages">
          {d.stages.map((s) => (
            <Button
              key={s.key}
              size="small"
              variant={s.key === stageKey ? 'contained' : 'outlined'}
              color={s.outcome === 'lost' ? 'error' : s.outcome === 'won' ? 'success' : 'inherit'}
              aria-pressed={s.key === stageKey}
              disabled={d.stages.findIndex((x) => x.key === s.key) < d.stages.findIndex((x) => x.key === stageKey)}
              onClick={() => {
                if (s.key === stageKey) return;
                if (s.outcome === 'lost') setMoving(s);
                else void move(s).catch((e: unknown) => setProblem(e instanceof Error ? e.message : 'The move failed'));
              }}
            >
              {s.name}
            </Button>
          ))}
        </Stack>
        {current?.exitCriteria && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>To move on: {current.exitCriteria}</Typography>}
      </Card>

      <Card title="Overview">
        <KeyValues items={[
          ['Email', str(v.email) + (d.emailStatus ? ` (${d.emailStatus})` : '')],
          ['Phone', str(v.phone)],
          ['WhatsApp', str(v.whatsapp)],
          ['Website', str(v.website)],
          ['Social profile', str(v.socialProfile)],
          ['Owner', str(v.owner)],
          ['Next follow-up', str(v.nextFollowUp) ? formatDate(str(v.nextFollowUp)) : "—"],
          ['Priority', str(v.priority)],
          ['Source', str(v.leadSource)],
          ['Do not contact', v.doNotContact === true ? 'Yes' : 'No'],
        ]} />
        {str(v.notes) && <Typography variant="body2" sx={{ mt: 1, whiteSpace: 'pre-wrap' }}>{str(v.notes)}</Typography>}
      </Card>

      <Card title="Lead quality" action={<Button size="small" color="inherit" disabled={busy} onClick={() => void check_()}>{busy ? 'Checking…' : 'Run checks'}</Button>}>
        {!score ? <Empty>No score yet. Record evidence or run the checks.</Empty> : (
          <Stack spacing={1.5}>
            <Stack direction="row" sx={{ alignItems: 'baseline', gap: 1, flexWrap: 'wrap' }}>
              <Typography variant="h1" component="p" aria-label="Score">{score.score}/{score.maxScore}</Typography>
              {score.classificationLabel && <StatusChip label={score.classificationLabel} tone={bandTone(score.tone)} />}
              <Typography variant="body2" color="text.secondary">Up to {score.potentialScore} once pending items are verified · model v{d.quality.version}</Typography>
            </Stack>
            <LinearProgress variant="determinate" value={Math.min(100, (score.score / Math.max(1, score.maxScore)) * 100)} aria-label="Score bar" />
            {score.gates.length > 0 && (
              <Typography variant="body2">
                Gates: {score.gates.map((g) => `${g.name} (${g.state})`).join(', ')}
              </Typography>
            )}
            {score.criteria.map((c) => (
              <Box key={c.key}>
                <Typography variant="subtitle2">{c.name} · {c.earned}/{c.max}{c.mandatory ? ' · required' : ''}</Typography>
                <Stack component="ul" spacing={0.5} sx={{ listStyle: 'none', p: 0, m: 0 }}>
                  {c.items.map((item) => {
                    const ev = d.quality.evidence[item.key];
                    return (
                      <Stack component="li" key={item.key} direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <StatusChip label={EVIDENCE[item.status].label} tone={EVIDENCE[item.status].tone} />
                        <Typography variant="body2" sx={{ flexGrow: 1 }}>
                          {item.name} ({item.earned}/{item.points}){ev?.note ? ` — ${ev.note}` : ''}{ev?.auto ? ' · automatic' : ''}
                        </Typography>
                        <Button size="small" color="inherit" onClick={() => setEvidence(item)} aria-label={`Evidence for ${item.name}`}>Evidence</Button>
                      </Stack>
                    );
                  })}
                </Stack>
              </Box>
            ))}
          </Stack>
        )}
      </Card>

      <Card title="Custom fields" action={d.fields.length > 0 ? <Button size="small" color="inherit" onClick={() => setEditingCustom(true)}>Edit</Button> : undefined}>
        {d.fields.length === 0 ? <Empty>No custom fields for this lead type. Owners add them under Settings.</Empty> : (
          <KeyValues items={d.fields.map((f) => [f.label, showCustom(f, custom[f.key])])} />
        )}
      </Card>

      <Card title="Reminders" action={<Button size="small" color="inherit" onClick={() => setAddingReminder(true)}>Add reminder</Button>}>
        {d.reminders.length === 0 ? <Empty>No reminders for this lead.</Empty> : (
          <Stack component="ul" spacing={0.5} sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {d.reminders.map((r) => (
              <Stack component="li" key={r.id} direction="row" sx={{ gap: 1, alignItems: 'center' }}>
                <StatusChip label={r.values.status === 'done' ? 'Done' : 'Pending'} tone={r.values.status === 'done' ? 'good' : 'warn'} />
                <Typography variant="body2">{str(r.values.title)} · {str(r.values.dueAt) ? formatDateTime(str(r.values.dueAt)) : "—"}</Typography>
              </Stack>
            ))}
          </Stack>
        )}
      </Card>

      <Card title="Calls">
        {d.calls.length === 0 ? <Empty>No calls logged for this lead.</Empty> : (
          <Stack component="ul" spacing={0.5} sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {d.calls.map((c) => <li key={c.id}><Typography variant="body2">{formatDateTime(c.createdAt)} · {str(c.values.status)} {str(c.values.notes)}</Typography></li>)}
          </Stack>
        )}
      </Card>

      <Scripts scripts={d.scripts} />
      <Templates leadId={id} templates={d.templates} />

      <Card title="Stage history">
        {d.history.length === 0 ? <Empty>No stage moves yet.</Empty> : (
          <Stack component="ul" spacing={0.5} sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {d.history.map((h) => (
              <li key={`${h.at}-${h.to}`}>
                <Typography variant="body2">
                  {formatDateTime(h.at)} · {d.stages.find((s) => s.key === h.from)?.name ?? (h.from || 'Start')} → {d.stages.find((s) => s.key === h.to)?.name ?? h.to} · {h.by}
                </Typography>
              </li>
            ))}
          </Stack>
        )}
      </Card>

      {moving && <LostDialog stage={moving} onClose={() => setMoving(null)} onSubmit={async (reason) => { await move(moving, reason); setMoving(null); }} />}
      {evidence && (
        <EvidenceDialog
          item={evidence}
          current={d.quality.evidence[evidence.key]}
          onClose={() => setEvidence(null)}
          onSave={async (input) => {
            await recordEvidence(org.slug, id, { key: evidence.key, ...input });
            setEvidence(null);
            detail.reload();
          }}
        />
      )}
      {editingCustom && (
        <CustomDialog
          fields={d.fields}
          values={custom}
          onClose={() => setEditingCustom(false)}
          onSave={async (values) => {
            await saveCustom(org.slug, id, { values, version: d.lead.version });
            setEditingCustom(false);
            detail.reload();
          }}
        />
      )}
      {addingReminder && (
        <ReminderDialog
          onClose={() => setAddingReminder(false)}
          onSave={async (values) => {
            await request(moduleApi(org.slug, 'reminders'), { method: 'POST', body: { values: { ...values, lead: id, status: 'pending' } } });
            setAddingReminder(false);
            detail.reload();
          }}
        />
      )}
    </Stack>
  );
}

function showCustom(f: CustomField, v: unknown): string {
  if (v === undefined || v === null || v === '') return '—';
  if (f.kind === 'boolean') return v === true ? 'Yes' : 'No';
  if (f.kind === 'select') {
    const list = Array.isArray(v) ? v : [v];
    return list.map((x) => f.options.find((o) => o.value === x)?.label ?? String(x)).join(', ');
  }
  if (f.kind === 'date' && typeof v === 'string') return formatDate(v);
  return String(v);
}

function LostDialog({ stage, onClose, onSubmit }: Readonly<{ stage: Stage; onClose: () => void; onSubmit: (reason: string) => Promise<void> }>) {
  const [reason, setReason] = useState('');
  return (
    <FormDialog title={`Move to ${stage.name}`} description="Why was this lead lost?" submitLabel="Move" danger onClose={onClose} onSubmit={() => onSubmit(reason)}>
      <TextField select size="small" label="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)}>
        <MenuItem value="">Not given</MenuItem>
        {LOST_REASONS.map(([value, label]) => <MenuItem key={value} value={value}>{label}</MenuItem>)}
      </TextField>
    </FormDialog>
  );
}

export function EvidenceDialog({ item, current, onClose, onSave }: Readonly<{
  item: ItemResult;
  current?: { status: Evidence; note: string; source: string };
  onClose: () => void;
  onSave: (input: { status: Evidence; note: string; source: string }) => Promise<void>;
}>) {
  const [draft, setDraft] = useState({ status: current?.status ?? item.status, note: current?.note ?? '', source: current?.source ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={item.name}
      description={item.guidance || 'Record what you checked and where.'}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(evidenceSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await onSave(checked.value);
      }}
    >
      <TextField select size="small" label="Status" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as Evidence })}>
        <MenuItem value="verified">Verified</MenuItem>
        <MenuItem value="pending">Pending</MenuItem>
        <MenuItem value="failed">Failed</MenuItem>
      </TextField>
      <TextField size="small" label="Note" multiline minRows={2} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} error={Boolean(errors.note)} helperText={errors.note} />
      <TextField size="small" label="Source link" value={draft.source} onChange={(e) => setDraft({ ...draft, source: e.target.value })} error={Boolean(errors.source)} helperText={errors.source} />
    </FormDialog>
  );
}

function CustomDialog({ fields, values, onClose, onSave }: Readonly<{ fields: CustomField[]; values: Record<string, unknown>; onClose: () => void; onSave: (v: Record<string, unknown>) => Promise<void> }>) {
  const [draft, setDraft] = useState<Record<string, unknown>>(() => ({ ...values }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: string, v: unknown) => setDraft((old) => ({ ...old, [k]: v }));
  return (
    <FormDialog title="Custom fields" onClose={onClose} onFieldErrors={setErrors} onSubmit={() => onSave(draft)}>
      {fields.map((f) => {
        const label = f.required ? f.label : `${f.label} (optional)`;
        const v = draft[f.key];
        const help = errors[f.key] ?? f.hint;
        if (f.kind === 'boolean') {
          return <FormControlLabel key={f.key} control={<Checkbox checked={v === true} onChange={(e) => set(f.key, e.target.checked)} />} label={f.label} />;
        }
        if (f.kind === 'select') {
          return (
            <TextField key={f.key} select size="small" label={label} value={typeof v === 'string' ? v : ''} onChange={(e) => set(f.key, e.target.value)} error={Boolean(errors[f.key])} helperText={help}>
              <MenuItem value="">—</MenuItem>
              {f.options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
            </TextField>
          );
        }
        return (
          <TextField
            key={f.key}
            size="small"
            label={label}
            type={f.kind === 'number' ? 'number' : f.kind === 'date' ? 'date' : 'text'}
            multiline={f.kind === 'textarea'}
            minRows={f.kind === 'textarea' ? 2 : undefined}
            placeholder={f.placeholder}
            value={v === undefined || v === null ? '' : String(v)}
            onChange={(e) => set(f.key, f.kind === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value)}
            error={Boolean(errors[f.key])}
            helperText={help}
            slotProps={f.kind === 'date' ? { inputLabel: { shrink: true } } : undefined}
          />
        );
      })}
    </FormDialog>
  );
}

function ReminderDialog({ onClose, onSave }: Readonly<{ onClose: () => void; onSave: (v: { title: string; dueAt: string; notes: string }) => Promise<void> }>) {
  const [draft, setDraft] = useState({ title: '', dueAt: '', notes: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Add reminder"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(reminderSchema, draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        await onSave({ ...checked.value, dueAt: new Date(checked.value.dueAt).toISOString() });
      }}
    >
      <TextField size="small" label="What to do" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} error={Boolean(errors.title)} helperText={errors.title} />
      <TextField size="small" label="Due" type="datetime-local" value={draft.dueAt} onChange={(e) => setDraft({ ...draft, dueAt: e.target.value })} error={Boolean(errors.dueAt)} helperText={errors.dueAt} slotProps={{ inputLabel: { shrink: true } }} />
      <TextField size="small" label="Notes (optional)" multiline minRows={2} value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
    </FormDialog>
  );
}

function Scripts({ scripts }: Readonly<{ scripts: PortalRecord[] }>) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card title="Call scripts">
      {scripts.length === 0 ? <Empty>No call scripts for this lead type.</Empty> : (
        <Stack spacing={1}>
          {scripts.map((s) => (
            <Box key={s.id}>
              <Button size="small" color="inherit" onClick={() => setOpen(open === s.id ? null : s.id)} aria-expanded={open === s.id}>{str(s.values.name)}</Button>
              {open === s.id && <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', pl: 1 }}>{str(s.values.script)}</Typography>}
            </Box>
          ))}
        </Stack>
      )}
    </Card>
  );
}

function Templates({ leadId, templates }: Readonly<{ leadId: string; templates: PortalRecord[] }>) {
  const { org } = usePortal();
  const [shown, setShown] = useState<Rendered | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const preview = async (t: PortalRecord) => {
    setProblem(null);
    try {
      setShown(await renderTemplate(org.slug, { subject: str(t.values.subject), body: str(t.values.body), leadId }));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The preview failed');
    }
  };
  return (
    <Card title="Email templates">
      {templates.length === 0 ? <Empty>No email templates for this lead type.</Empty> : (
        <Stack spacing={1}>
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            {templates.map((t) => <Button key={t.id} size="small" variant="outlined" color="inherit" onClick={() => void preview(t)}>{str(t.values.name)}</Button>)}
          </Stack>
          {problem && <Alert severity="error">{problem}</Alert>}
          {shown && (
            <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }} aria-label="Email preview">
              <Typography variant="subtitle2">{shown.subject}</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{shown.body}</Typography>
            </Box>
          )}
        </Stack>
      )}
    </Card>
  );
}

