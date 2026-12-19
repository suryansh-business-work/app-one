/** What to do about the competitors: suggestions to plan, give to somebody as a task, finish or dismiss. */
import { Card, formatDateTime, FormDialog, StaffPicker, StatusChip, useApi, usePortal, type Tone } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { addDays, Empty, Loading, Problem, today, useRun } from '../common.tsx';
import { changeSuggestion, suggestionsPath, type Suggestion } from './api.ts';

const STATES: Record<string, { label: string; tone: Tone }> = {
  new: { label: 'New', tone: 'info' },
  planned: { label: 'Planned', tone: 'neutral' },
  'in-progress': { label: 'In progress', tone: 'warn' },
  done: { label: 'Done', tone: 'good' },
  dismissed: { label: 'Dismissed', tone: 'neutral' },
};
const states = Object.entries(STATES).map(([v, s]) => <MenuItem key={v} value={v}>{s.label}</MenuItem>);

export function Suggestions({ onChanged }: Readonly<{ onChanged: () => void }>) {
  const { org } = usePortal();
  const all = useApi<{ items: Suggestion[] }>(suggestionsPath(org.slug));
  const [status, setStatus] = useState('new');
  if (!all.data) return all.error ? <Problem error={all.error} retry={all.reload} /> : <Loading />;
  return (
    <Stack spacing={2}>
      <TextField select size="small" label="Show" value={status} onChange={(e) => setStatus(e.target.value)} sx={{ maxWidth: 220 }}>
        <MenuItem value="all">All</MenuItem>
        {states}
      </TextField>
      <SuggestionCards
        items={all.data.items.filter((s) => status === 'all' || s.status === status)}
        onChanged={() => {
          all.reload();
          onChanged();
        }}
      />
    </Stack>
  );
}

export function SuggestionCards({ items, onChanged }: Readonly<{ items: Suggestion[]; onChanged: () => void }>) {
  const { org } = usePortal();
  const [busy, run] = useRun();
  const [giving, setGiving] = useState<Suggestion | null>(null);
  const move = async (s: Suggestion, status: string) => {
    await run(() => changeSuggestion(org.slug, s.id, { status }), 'Suggestion updated.');
    onChanged();
  };
  return (
    <Stack spacing={1.5}>
      {items.length === 0 && <Empty>No suggestions here. Analyse a competitor with AI to get some.</Empty>}
      {items.map((s) => (
        <Card key={s.id}>
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
            <Typography variant="h3" component="h3" sx={{ flexGrow: 1 }}>{s.title}</Typography>
            <StatusChip {...STATES[s.status]!} />
          </Stack>
          <Typography variant="caption" color="text.secondary">
            {`From ${s.competitorName}, ${formatDateTime(s.createdAt)} · Area: ${s.area} · Impact: ${s.impact} · Effort: ${s.effort}`}
          </Typography>
          <Typography variant="body2" sx={{ mt: 1 }}>{s.reason}</Typography>
          <Box component="ol" sx={{ my: 1, pl: 3 }}>{s.steps.map((x) => <li key={x}><Typography variant="body2">{x}</Typography></li>)}</Box>
          {s.task && <Typography variant="body2">Task of {s.assignee}: {s.taskStatus ?? 'deleted'}</Typography>}
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', mt: 1 }}>
            {!s.task && <Button variant="outlined" color="inherit" onClick={() => setGiving(s)} aria-label={`Make a task: ${s.title}`}>Make a task</Button>}
            <TextField select size="small" label="Where it stands" value={s.status} disabled={busy} onChange={(e) => void move(s, e.target.value)} sx={{ minWidth: 160 }}>{states}</TextField>
          </Stack>
        </Card>
      ))}
      {giving && (
        <TaskDialog
          suggestion={giving}
          onClose={() => setGiving(null)}
          onDone={() => {
            setGiving(null);
            onChanged();
          }}
        />
      )}
    </Stack>
  );
}

function TaskDialog({ suggestion, onClose, onDone }: Readonly<{ suggestion: Suggestion; onClose: () => void; onDone: () => void }>) {
  const { org, session } = usePortal();
  const [assignee, setAssignee] = useState(session.user.email);
  const [dueDate, setDue] = useState(addDays(today(), 7));
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Make a task"
      description={suggestion.title}
      submitLabel="Create the task"
      onClose={onClose}
      onFieldErrors={setErrors}
      disabled={!assignee}
      onSubmit={async () => {
        setErrors({});
        await changeSuggestion(org.slug, suggestion.id, { assignee, dueDate });
        onDone();
      }}
    >
      <StaffPicker label="Who does it" value={assignee || null} onChange={(m) => setAssignee(m?.email ?? '')} error={Boolean(errors.assignee)} helperText={errors.assignee} />
      <TextField type="date" label="Due" value={dueDate} onChange={(e) => setDue(e.target.value)} error={Boolean(errors.dueDate)} helperText={errors.dueDate} slotProps={{ inputLabel: { shrink: true } }} />
    </FormDialog>
  );
}
