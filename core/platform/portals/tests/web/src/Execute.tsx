/** Running one case of a manual run: a result and a note per step, the case's own result, and files as evidence. */
import { errorMessage, FieldInput, formatDateTime, KeyValues, notifySuccess, orgApi, request, usePortal, type FileValue } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { textOf, type CaseResult } from './api.ts';
import { BugChip, BugDialog, Files, filesOf, Plain, SelectField } from './common.tsx';

const MARKS = [['passed', 'Passed'], ['failed', 'Failed'], ['blocked', 'Blocked'], ['skipped', 'Skipped']] as const;
const RESULTS = MARKS.map(([value, label]) => ({ value, label }));

/** The result the steps add up to, as the server works it out. */
export function resultOf(marks: ReadonlyArray<{ status: string }>): string {
  const has = (status: string) => marks.some((m) => m.status === status);
  if (has('failed')) return 'failed';
  if (has('blocked')) return 'blocked';
  if (!marks.some((m) => m.status)) return 'untested';
  if (has('')) return 'in-progress';
  return has('passed') ? 'passed' : 'skipped';
}

export function Execute({ result, locked, onSaved, onNext }: Readonly<{
  result: CaseResult;
  /** The run is finished: everything is shown, nothing can be changed. */
  locked: boolean;
  onSaved: () => void;
  /** Goes to the next case nobody has run; left out when there is none. */
  onNext?: () => void;
}>) {
  const { definition, org } = usePortal();
  const t = (key: string) => textOf(result, key);
  const [marks, setMarks] = useState(result.stepList.map(({ status, note }) => ({ status, note })));
  // "" follows the steps; a result chosen against them is kept as it was chosen.
  const [status, setStatus] = useState(t('status') === resultOf(result.stepList) ? '' : t('status'));
  const [note, setNote] = useState(t('note'));
  const [evidence, setEvidence] = useState<FileValue[]>(filesOf(result.values.evidence));
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bug, setBug] = useState(false);
  const url = `${orgApi(org.slug)}/case-results/${result.id}`;
  const field = definition.modules.find((m) => m.id === 'case-results')!.fields.find((f) => f.key === 'evidence')!;
  const mark = (index: number, next: Partial<{ status: string; note: string }>) => setMarks(marks.map((m, i) => (i === index ? { ...m, ...next } : m)));

  const save = async (then?: () => void) => {
    setBusy(true);
    setProblem(null);
    try {
      await request(url, { method: 'PUT', body: { marks, status: status || null, note, evidence, version: result.version } });
      notifySuccess('Result saved.');
      onSaved();
      then?.();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={1.5}>
      {t('preconditions') && <div><Typography variant="subtitle2">Before you start</Typography><Plain>{t('preconditions')}</Plain></div>}
      {result.stepList.length > 0 && (
        <Box component="ol" aria-label="Steps" sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {result.stepList.map((step, i) => {
            const own = marks[i]!;
            return (
              <Box component="li" key={i} aria-label={`Step ${i + 1}`} sx={{ borderBottom: 1, borderColor: 'divider', py: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{i + 1}. {step.action}</Typography>
                {step.expected && <Typography variant="body2" color="text.secondary">Should happen: {step.expected}</Typography>}
                <Stack direction="row" sx={{ gap: 1, mt: 0.75, flexWrap: 'wrap' }}>
                  <ToggleButtonGroup size="small" exclusive disabled={locked} value={own.status} onChange={(_, next: string | null) => mark(i, { status: next ?? '' })} aria-label={`Result of step ${i + 1}`}>
                    {MARKS.map(([value, label]) => <ToggleButton key={value} value={value}>{label}</ToggleButton>)}
                  </ToggleButtonGroup>
                  <TextField size="small" label="Note" disabled={locked} value={own.note} onChange={(e) => mark(i, { note: e.target.value })} sx={{ flexGrow: 1 }} slotProps={{ htmlInput: { maxLength: 300 } }} />
                </Stack>
              </Box>
            );
          })}
        </Box>
      )}
      <SelectField label="Result of the case" all={marks.length > 0 ? 'As the steps say' : 'Not run yet'} options={RESULTS} value={status} onChange={setStatus} disabled={locked} />
      <TextField size="small" label="Note" multiline minRows={2} disabled={locked} value={note} onChange={(e) => setNote(e.target.value)} helperText="Say what went wrong when the case failed or is blocked." />
      {locked ? <Files files={evidence} /> : <FieldInput field={field} value={evidence} module="case-results" onChange={(v) => setEvidence(v as FileValue[])} />}
      {problem && <Alert severity="error">{problem}</Alert>}
      {!locked && (
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
          <Button variant="contained" disabled={busy} onClick={() => void save()}>Save result</Button>
          {onNext && <Button color="inherit" variant="outlined" disabled={busy} onClick={() => void save(onNext)}>Save and open the next</Button>}
        </Stack>
      )}
      {result.bug && <div>Bug: <BugChip bug={result.bug} /></div>}
      {!result.bug && ['failed', 'blocked'].includes(t('status')) && <div><Button color="inherit" variant="outlined" onClick={() => setBug(true)}>Raise bug</Button></div>}
      {t('executedAt') && <KeyValues items={[['Run by', t('executedBy') || 'An AI client'], ['Run at', formatDateTime(t('executedAt'))]]} />}
      {bug && <BugDialog path={`${url}/bug`} title={`${t('title')} fails`.slice(0, 180)} onDone={onSaved} onClose={() => setBug(false)} />}
    </Stack>
  );
}
