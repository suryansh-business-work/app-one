/**
 * Settings › Lead surveys: the surveys a lead can be sent or filled for. Each has a title, a lead type and category
 * (which pick it on the lead's Survey tab), an active switch and questions: a Section starts a new step; Text, Long
 * text and Choice (one or several of the options) are answered, optionally required. Owners and admins change them.
 */
import { Card, Empty, errorMessage, FormDialog, Loading, notifyError, notifySuccess, Problem, SectionHeader, StatusChip, useApi, useConfirm, usePortal } from '@dashapp/platform-ui';
import AddOutlined from '@mui/icons-material/AddOutlined';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { deleteSurvey, saveSurvey, surveysPath, type Survey, type SurveyInput, type SurveyQuestionDef } from '../detail/tabsApi.ts';

const KIND_LABEL: Record<SurveyQuestionDef['type'], string> = { SECTION: 'Section', TEXT: 'Text', TEXTAREA: 'Long text', MCQ: 'Choice' };

export const blankQuestion = (type: SurveyQuestionDef['type'] = 'TEXT'): SurveyQuestionDef => ({ qid: '', type, label: '', help: '', required: false, multi: false, options: [] });

/** The editor's checks (the server checks the same). */
export function checkSurvey(s: SurveyInput): string | null {
  if (!s.title.trim()) return 'Give the survey a title.';
  for (const [i, q] of s.questions.entries()) {
    if (!q.label.trim()) return `Question ${i + 1} needs a label.`;
    if (q.type === 'MCQ' && q.options.filter((o) => o.trim()).length < 2) return `Question ${i + 1}: a choice needs at least two options.`;
  }
  if (!s.questions.some((q) => q.type !== 'SECTION')) return 'Add at least one question.';
  return null;
}

function QuestionRow({ q, index, count, onChange, onMove, onRemove }: Readonly<{
  q: SurveyQuestionDef; index: number; count: number; onChange: (q: SurveyQuestionDef) => void; onMove: (by: -1 | 1) => void; onRemove: () => void;
}>) {
  return (
    <Paper variant="outlined" sx={{ p: 1.25 }} role="group" aria-label={`Question ${index + 1}`}>
      <Stack spacing={1}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
          <TextField select size="small" label="Type" value={q.type} onChange={(e) => onChange({ ...q, type: e.target.value as SurveyQuestionDef['type'] })} sx={{ minWidth: 140 }}>
            {(Object.keys(KIND_LABEL) as SurveyQuestionDef['type'][]).map((k) => <MenuItem key={k} value={k}>{KIND_LABEL[k]}</MenuItem>)}
          </TextField>
          <TextField size="small" fullWidth label={q.type === 'SECTION' ? 'Section title' : 'Question'} value={q.label} onChange={(e) => onChange({ ...q, label: e.target.value })} />
          <Stack direction="row">
            <IconButton aria-label="Move up" disabled={index === 0} onClick={() => onMove(-1)}><ArrowUpward fontSize="small" /></IconButton>
            <IconButton aria-label="Move down" disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDownward fontSize="small" /></IconButton>
            <IconButton aria-label={`Remove question ${index + 1}`} onClick={onRemove}><DeleteOutline fontSize="small" /></IconButton>
          </Stack>
        </Stack>
        {q.type !== 'SECTION' && (
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
            <TextField size="small" fullWidth label="Help text (optional)" value={q.help} onChange={(e) => onChange({ ...q, help: e.target.value })} />
            <FormControlLabel control={<Checkbox checked={q.required} onChange={(e) => onChange({ ...q, required: e.target.checked })} />} label="Required" />
            {q.type === 'MCQ' && <FormControlLabel control={<Checkbox checked={q.multi} onChange={(e) => onChange({ ...q, multi: e.target.checked })} />} label="Several answers" />}
          </Stack>
        )}
        {q.type === 'MCQ' && (
          <TextField size="small" multiline minRows={2} label="Options (one per line)" value={q.options.join('\n')} onChange={(e) => onChange({ ...q, options: e.target.value.split('\n') })} />
        )}
      </Stack>
    </Paper>
  );
}

function SurveyEditor({ survey, types, onClose, onSaved }: Readonly<{ survey: Survey | null; types: Array<{ value: string; label: string }>; onClose: () => void; onSaved: () => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState<SurveyInput>(survey
    ? { title: survey.title, description: survey.description, category: survey.category, subCategory: survey.subCategory, active: survey.active, questions: survey.questions }
    : { title: '', description: '', category: '', subCategory: '', active: true, questions: [blankQuestion()] });
  const setQ = (i: number, q: SurveyQuestionDef) => setDraft({ ...draft, questions: draft.questions.map((x, j) => (j === i ? q : x)) });
  const move = (i: number, by: -1 | 1) => {
    const list = [...draft.questions];
    const [q] = list.splice(i, 1);
    list.splice(i + by, 0, q!);
    setDraft({ ...draft, questions: list });
  };
  return (
    <FormDialog
      title={survey ? 'Edit survey' : 'New survey'}
      maxWidth="md"
      onClose={onClose}
      onSubmit={async () => {
        const clean = { ...draft, questions: draft.questions.map((q) => ({ ...q, options: q.options.map((o) => o.trim()).filter(Boolean) })) };
        const problem = checkSurvey(clean);
        if (problem) throw new Error(problem);
        await saveSurvey(org.slug, clean, survey?.id);
        notifySuccess('Survey saved.');
        onSaved();
        return undefined;
      }}
    >
      <TextField size="small" label="Title" required value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
      <TextField size="small" label="Description (optional)" multiline minRows={2} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <TextField select size="small" label="Lead type" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} sx={{ minWidth: 200 }}>
          <MenuItem value="">Every type</MenuItem>
          {types.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
        </TextField>
        <TextField size="small" fullWidth label="Category (optional)" value={draft.subCategory} onChange={(e) => setDraft({ ...draft, subCategory: e.target.value })} />
        <FormControlLabel control={<Switch checked={draft.active} onChange={(e) => setDraft({ ...draft, active: e.target.checked })} />} label="Active" />
      </Stack>
      <Typography variant="subtitle2">Questions</Typography>
      {draft.questions.map((q, i) => (
        <QuestionRow key={i} q={q} index={i} count={draft.questions.length} onChange={(x) => setQ(i, x)} onMove={(by) => move(i, by)}
          onRemove={() => setDraft({ ...draft, questions: draft.questions.filter((_, j) => j !== i) })} />
      ))}
      <Stack direction="row" spacing={1}>
        <Button size="small" color="inherit" startIcon={<AddOutlined />} onClick={() => setDraft({ ...draft, questions: [...draft.questions, blankQuestion()] })}>Add question</Button>
        <Button size="small" color="inherit" startIcon={<AddOutlined />} onClick={() => setDraft({ ...draft, questions: [...draft.questions, blankQuestion('SECTION')] })}>Add section</Button>
      </Stack>
    </FormDialog>
  );
}

export function SurveySettings({ title }: Readonly<{ title: string }>) {
  const { org, definition } = usePortal();
  const confirm = useConfirm();
  const data = useApi<{ surveys: Survey[] }>(surveysPath(org.slug));
  const [editing, setEditing] = useState<Survey | 'new' | null>(null);
  const types = definition.modules.find((m) => m.id === 'leads')?.fields.find((f) => f.key === 'leadType')?.options ?? [];
  const typeLabel = (v: string) => (v ? types.find((t) => t.value === v)?.label ?? v : 'Every type');

  const remove = async (s: Survey) => {
    if (!(await confirm({ title: `Delete ${s.title}?`, message: 'Answers already logged on leads stay.', confirmLabel: 'Delete', destructive: true }))) return;
    try { await deleteSurvey(org.slug, s.id); notifySuccess('Survey deleted.'); data.reload(); } catch (e) { notifyError(errorMessage(e)); }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Surveys to fill for a lead or send as a public link, picked by lead type and category." actions={<Button variant="contained" color="inherit" onClick={() => setEditing('new')}>New survey</Button>} />
      {data.loading && !data.data && <Loading />}
      {data.error && !data.data && <Problem error={data.error} retry={data.reload} />}
      {data.data && data.data.surveys.length === 0 && <Empty>No surveys yet. Create one to use it on leads.</Empty>}
      {data.data?.surveys.map((s) => (
        <Card key={s.id} title={s.title} action={<StatusChip label={s.active ? 'Active' : 'Off'} tone={s.active ? 'good' : 'neutral'} />}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }}>
            <Typography variant="body2" color="text.secondary" sx={{ flexGrow: 1 }}>
              {typeLabel(s.category)}{s.subCategory ? ` / ${s.subCategory}` : ''} · {s.questions.filter((q) => q.type !== 'SECTION').length} questions in {s.sections.length} step{s.sections.length === 1 ? '' : 's'}
            </Typography>
            <Button size="small" color="inherit" onClick={() => setEditing(s)}>Edit</Button>
            <Button size="small" color="error" onClick={() => void remove(s)}>Delete</Button>
          </Stack>
        </Card>
      ))}
      {editing && <SurveyEditor survey={editing === 'new' ? null : editing} types={types} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); data.reload(); }} />}
    </Stack>
  );
}
