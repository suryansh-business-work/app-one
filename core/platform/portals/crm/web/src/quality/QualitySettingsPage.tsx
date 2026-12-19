/**
 * Settings → Lead quality score: the scoring model every lead type shares, and the own models of the types that need
 * one (picked with `?type=`). A type's own model starts from the shared one, scores its leads once it is published,
 * and can be given up again. Shows the published version and any draft;
 * a manager starts a draft (from the published version or any older one), edits it with the rules checked as they
 * type, saves it, and publishes it with a change note — which rescores the model's leads in a background job. Below: every
 * version and the change log.
 */
import {
  type DataColumn, DataTable, errorMessage, formatDateTime, FormScope, FormText, type InferType, notifySuccess, notifyWarning, SectionHeader, StatusChip, useApi, useConfirm,
  useDebounced, usePortal, useSchemaForm,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { labelOf, Loading, Problem, useParam } from '../common.tsx';
import {
  changesPath,
  discardDraft,
  draftFromVersion,
  issuesOf,
  isConflict,
  modelPath,
  publishModel,
  saveDraft,
  shareModel,
  validate,
  type Issue,
  type QualityConfig,
  type QualityEvent,
  type QualityModel,
  type QualitySettingsAnswer,
} from './api.ts';
import { modelSchema } from '../schemas.ts';
import { ConfigForm, DEFAULT_LIMITS, readModel } from './ConfigForm.tsx';
import { CHANGE_KINDS, MODEL_STATUS, VIA } from './labels.ts';

const who = (m: QualityModel) => m.publishedBy ?? m.updatedBy ?? m.createdBy ?? '—';

/** "1 problem to fix before publishing." / "Ready to publish." */
export const publishHint = (issues: number): string =>
  issues === 0 ? 'Ready to publish.' : `${issues} ${issues === 1 ? 'problem' : 'problems'} to fix before publishing.`;

/** ". Rescoring 7 leads in the background." after a change of model; just "." without leads. */
const rescoring = (total: number): string => (total > 0 ? `. Rescoring ${total} ${total === 1 ? 'lead' : 'leads'} in the background.` : '.');

const NONE: Issue[] = [];
type Model = InferType<typeof modelSchema>;

/** The editor of one draft: remounted (by key) whenever the draft on the server changes. */
function DraftEditor({ org, type, answer, onSaved, onConflict }: Readonly<{
  org: string;
  type: string;
  answer: QualitySettingsAnswer;
  onSaved: () => void;
  onConflict: () => void;
}>) {
  const draft = answer.draft!;
  const confirm = useConfirm();
  const [issues, setIssues] = useState<Issue[]>([]);
  const [busy, setBusy] = useState<'' | 'save' | 'publish' | 'discard'>('');
  const [error, setError] = useState('');
  const limits = answer.limits ?? DEFAULT_LIMITS;
  const form = useSchemaForm(modelSchema, {
    defaultValues: { ...draft.config, changeNote: draft.changeNote ?? '' },
    onSubmit: (values, intent) => (intent === 'save' ? onSave(values) : onPublish(values)),
  });
  const { changeNote, ...typed } = form.watch();
  const checked = useDebounced(JSON.stringify(readModel(typed)), 400);

  useEffect(() => {
    let live = true;
    validate(org, JSON.parse(checked) as QualityConfig, 'publish')
      .then((r) => live && setIssues(r.issues))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [org, checked]);

  const fail = (err: unknown) => {
    if (isConflict(err)) {
      onConflict();
      return;
    }
    const found = issuesOf(err);
    if (found.length) setIssues(found);
    setError(errorMessage(err));
  };

  /** Saves the form; gives the draft's new revision. */
  const save = async ({ changeNote: note, ...config }: Model): Promise<number | null> => {
    const answerOf = await saveDraft(org, type, { config, revision: draft.revision, changeNote: note });
    form.reset(form.getValues());
    return answerOf.draft.revision;
  };

  const onSave = async (values: Model) => {
    setBusy('save');
    setError('');
    try {
      await save(values);
      notifySuccess('Draft saved.');
      onSaved();
    } catch (err) {
      fail(err);
    } finally {
      setBusy('');
    }
  };

  const onPublish = async (values: Model) => {
    const ok = await confirm({
      title: `Publish version ${draft.version}?`,
      message: `${type ? `Every ${labelOf(answer.leadTypes, type)} lead` : answer.leadTypes.some((t) => t.own) ? 'Every lead that uses the shared model' : 'Every lead'} is scored again with this model in the background. The current version is archived and can be restored later.`,
      confirmLabel: 'Publish',
    });
    if (!ok) return;
    setBusy('publish');
    setError('');
    try {
      const revision = form.changed ? await save(values) : draft.revision;
      const r = await publishModel(org, type, { revision: revision ?? draft.revision, changeNote: values.changeNote || undefined });
      notifySuccess(`Version ${r.published.version} published${rescoring(r.total)}`);
      onSaved();
    } catch (err) {
      fail(err);
    } finally {
      setBusy('');
    }
  };

  const onDiscard = async () => {
    const ok = await confirm({ title: 'Discard this draft?', message: 'The changes in the draft are lost. The published version stays as it is.', confirmLabel: 'Discard', destructive: true });
    if (!ok) return;
    setBusy('discard');
    setError('');
    try {
      await discardDraft(org, type);
      notifyWarning('Draft discarded.');
      onSaved();
    } catch (err) {
      fail(err);
    } finally {
      setBusy('');
    }
  };

  return (
    <FormScope value={form}>
      <Stack spacing={2}>
        <ConfigForm readOnly={false} issues={issues} autoChecks={answer.autoChecks} thresholdChecks={answer.thresholdChecks ?? []} limits={limits} />
        <Paper variant="outlined" sx={{ p: 1.5 }}>
          <Stack spacing={1.5}>
            <FormText name="changeNote" label="Change note" multiline minRows={2} hint={`What changed and why (${changeNote.length}/${limits.note}).`} slotProps={{ htmlInput: { maxLength: limits.note } }} />
            <Typography variant="body2" color={issues.length ? 'error' : 'success.main'} aria-live="polite">{publishHint(issues.length)}</Typography>
            {issues.some((i) => i.path.endsWith('.key')) && (
              <Box component="ul" aria-label="Key problems" sx={{ m: 0, pl: 2.5, color: 'error.main' }}>
                {issues.filter((i) => i.path.endsWith('.key')).map((i) => <Typography component="li" variant="body2" key={i.path}>{i.message}</Typography>)}
              </Box>
            )}
            {error && <Alert severity="error">{error}</Alert>}
            <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
              <Button variant="outlined" color="inherit" onClick={() => void form.submit()} disabled={busy !== ''}>{busy === 'save' ? 'Saving…' : 'Save draft'}</Button>
              <Button variant="contained" onClick={() => void form.submit(undefined, 'continue')} disabled={busy !== '' || issues.length > 0}>{busy === 'publish' ? 'Publishing…' : 'Publish'}</Button>
              <Button color="error" onClick={() => void onDiscard()} disabled={busy !== ''}>{busy === 'discard' ? 'Discarding…' : 'Discard draft'}</Button>
              {form.changed && <Typography variant="caption" color="text.secondary" sx={{ alignSelf: 'center' }}>Unsaved changes.</Typography>}
            </Stack>
          </Stack>
        </Paper>
      </Stack>
    </FormScope>
  );
}

/** A model to read. */
function ModelView({ config, answer }: Readonly<{ config: QualityConfig; answer: QualitySettingsAnswer }>) {
  const values = { ...config, changeNote: '' };
  const form = useSchemaForm(modelSchema, { defaultValues: values, values });
  return <FormScope value={form}><ConfigForm readOnly issues={NONE} autoChecks={answer.autoChecks} thresholdChecks={answer.thresholdChecks ?? []} limits={answer.limits ?? DEFAULT_LIMITS} /></FormScope>;
}

export function QualitySettingsPage({ title }: Readonly<{ title: string }>) {
  const [type, setType] = useParam('type');
  // A fresh page per model: a conflict or an error of one never shows on another.
  return <ModelPage key={type} title={title} type={type} onType={setType} />;
}

function ModelPage({ title, type, onType }: Readonly<{ title: string; type: string; onType: (type: string | null) => void }>) {
  const org = usePortal().org.slug;
  const confirm = useConfirm();
  const { data, error, loading, reload } = useApi<QualitySettingsAnswer>(modelPath(org, type));
  const changes = useApi<{ events: QualityEvent[] }>(changesPath(org, type));
  const [conflict, setConflict] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');

  const refresh = () => {
    setConflict(false);
    reload();
    changes.reload();
  };

  const startFrom = async (version: number, restoring: boolean) => {
    if (restoring) {
      const ok = await confirm({
        title: `Restore version ${version}?`,
        message: data?.draft ? 'The draft is replaced with this version. Your unpublished changes are lost.' : 'A new draft is started from this version. Nothing changes until you publish it.',
        confirmLabel: 'Restore',
      });
      if (!ok) return;
    }
    setStarting(true);
    setStartError('');
    try {
      // The first draft of a lead type's own model copies the shared one.
      await draftFromVersion(org, type, version, !restoring && !data!.own);
      notifySuccess(restoring ? `Draft started from version ${version}.` : 'Draft started.');
      refresh();
    } catch (err) {
      setStartError(errorMessage(err));
    } finally {
      setStarting(false);
    }
  };

  const useShared = async () => {
    const ok = await confirm({
      title: `Use the shared scoring model for ${labelOf(data!.leadTypes, type)}?`,
      message: 'Its leads are scored again with the shared model in the background. Its own versions stay here to restore.',
      confirmLabel: 'Use the shared model',
      destructive: true,
    });
    if (!ok) return;
    setStarting(true);
    setStartError('');
    try {
      const r = await shareModel(org, type);
      notifySuccess(`${labelOf(data!.leadTypes, type)} uses the shared scoring model again${rescoring(r.total)}`);
      refresh();
    } catch (err) {
      setStartError(errorMessage(err));
    } finally {
      setStarting(false);
    }
  };

  if (loading && !data) return <Loading />;
  if (error || !data) return <Problem error={error ?? new Error('Could not load the scoring model.')} retry={reload} />;

  const { published, draft, canManage, own } = data;
  const label = labelOf(data.leadTypes, type);
  const ownTypes = data.leadTypes.filter((t) => t.own);
  const editing = Boolean(draft && canManage);
  const shown = draft ?? published;

  const versionColumns: DataColumn<QualityModel>[] = [
    { field: 'version', header: 'Version', type: 'number', sortable: true, render: (m) => `v${m.version}` },
    { field: 'status', header: 'Status', render: (m) => <StatusChip label={MODEL_STATUS[m.status]?.label ?? m.status} tone={MODEL_STATUS[m.status]?.tone ?? 'neutral'} /> },
    { field: 'changeNote', header: 'Change note', render: (m) => m.changeNote || '—' },
    { field: 'weightageTotal', header: 'Weightage', type: 'number', render: (m) => `${m.weightageTotal}%` },
    { field: 'publishedAt', header: 'Published', sortable: true, value: (m) => m.publishedAt ?? '', render: (m) => (m.publishedAt ? formatDateTime(m.publishedAt) : '—') },
    { field: 'by', header: 'By', value: who, render: who },
    {
      field: 'actions',
      header: 'Actions',
      type: 'actions',
      render: (m) =>
        canManage && m.status !== 'draft' ? (
          <Button size="small" onClick={() => void startFrom(m.version, true)} disabled={starting} aria-label={`Restore version ${m.version}`}>Restore</Button>
        ) : null,
    },
  ];

  const eventColumns: DataColumn<QualityEvent>[] = [
    { field: 'at', header: 'When', sortable: true, value: (e) => e.at ?? '', render: (e) => (e.at ? formatDateTime(e.at) : '—') },
    { field: 'kind', header: 'Change', render: (e) => CHANGE_KINDS[e.kind] ?? e.kind },
    { field: 'version', header: 'Version', type: 'number', render: (e) => (e.version ? `v${e.version}` : '—') },
    { field: 'note', header: 'Note', render: (e) => e.note || '—' },
    { field: 'by', header: 'By' },
    { field: 'via', header: 'How', render: (e) => VIA[e.via] ?? e.via },
  ];

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="How leads are scored: criteria with weightage, required gates, automatic checks and bands."
        actions={
          canManage && own ? (
            <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
              {type && <Button color="inherit" onClick={() => void useShared()} disabled={starting}>Use the shared model</Button>}
              {!draft && <Button variant="contained" onClick={() => void startFrom(published.version, false)} disabled={starting}>{starting ? 'Starting…' : 'Edit'}</Button>}
            </Stack>
          ) : undefined
        }
      />
      <TextField
        select
        size="small"
        label="Scoring model for"
        value={type}
        onChange={(e) => onType(e.target.value || null)}
        slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}
        sx={{ maxWidth: 360 }}
        helperText={type || ownTypes.length === 0 ? undefined : `${ownTypes.map((t) => t.label).join(', ')}: own model, not changed here.`}
      >
        <MenuItem value="">Every lead type (shared)</MenuItem>
        {data.leadTypes.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}{t.own ? ' · own model' : ''}</MenuItem>)}
      </TextField>
      {!own && (
        <Alert
          severity="info"
          action={canManage && !draft ? <Button color="inherit" size="small" disabled={starting} onClick={() => void startFrom(published.version, false)}>Give it its own model</Button> : undefined}
        >
          {draft ? `${label} uses the shared model until its own one is published.` : `${label} uses the shared model.`}
        </Alert>
      )}
      <Paper variant="outlined" sx={{ p: 1.5 }}>
        <Stack spacing={0.5}>
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
            <StatusChip label={`${own ? 'Published' : 'Shared'} v${published.version}`} tone="good" />
            {draft && <StatusChip label={`Draft v${draft.version}`} tone="warn" />}
            {!canManage && <StatusChip label="Read only" />}
          </Stack>
          <Typography variant="body2" color="text.secondary">
            {own ? 'Published' : 'Shared'} version {published.version}
            {published.publishedAt ? ` on ${formatDateTime(published.publishedAt)}` : ''}
            {published.publishedBy ? ` by ${published.publishedBy}` : ''}
            {published.changeNote ? `: ${published.changeNote}` : '.'}
          </Typography>
          {!draft && <Typography variant="body2" color="text.secondary">No draft.</Typography>}
          {draft && (
            <Typography variant="body2" color="text.secondary">
              Draft version {draft.version}, saved {draft.updatedAt ? formatDateTime(draft.updatedAt) : 'just now'}
              {draft.updatedBy ? ` by ${draft.updatedBy}` : ''}.
            </Typography>
          )}
        </Stack>
      </Paper>
      {startError && <Alert severity="error">{startError}</Alert>}
      {conflict && (
        <Alert severity="warning" action={<Button color="inherit" size="small" onClick={refresh}>Reload</Button>}>
          The draft changed after you opened it. Reload to see the latest before saving or publishing.
        </Alert>
      )}
      {editing ? (
        <DraftEditor key={`${draft!.id}:${draft!.revision}:${draft!.status}`} org={org} type={type} answer={data} onSaved={refresh} onConflict={() => setConflict(true)} />
      ) : (
        <>
          {draft && !canManage && <Alert severity="info">A draft is being prepared. Only managers can edit it.</Alert>}
          <ModelView config={shown.config} answer={data} />
        </>
      )}

      <Box>
        <Typography variant="subtitle1" sx={{ mb: 1 }}>Versions</Typography>
        <DataTable
          tableId="crm-quality-versions"
          ariaLabel="Model versions"
          columns={versionColumns}
          rows={data.versions}
          getRowId={(m) => m.id}
          defaultSort={{ field: 'version', dir: 'desc' }}
          savedViews={false}
          emptyText="No versions yet."
        />
      </Box>
      <Box>
        <Typography variant="subtitle1" sx={{ mb: 1 }}>Change log</Typography>
        {changes.error ? (
          <Problem error={changes.error} retry={changes.reload} />
        ) : (
          <DataTable
            tableId="crm-quality-changes"
            ariaLabel="Change log"
            columns={eventColumns}
            rows={changes.data?.events ?? []}
            getRowId={(e) => e.id}
            defaultSort={{ field: 'at', dir: 'desc' }}
            savedViews={false}
            emptyText={changes.loading ? 'Loading…' : 'No changes yet.'}
          />
        )}
      </Box>
    </Stack>
  );
}
