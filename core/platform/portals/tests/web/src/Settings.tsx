/** How release confidence is worked out, whether failing tests raise bugs, and how long runs are kept. */
import { canManage, Card, errorMessage, formatDateTime, Loading, notifySuccess, orgApi, Problem, request, SectionHeader, useApi, usePortal, ApiError } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import type { SavedSettings, SignalId, TestsSettings } from './api.ts';
import { isConflict } from './common.tsx';
import { SIGNALS } from './Quality.tsx';

const HELP: Record<SignalId, string> = {
  automated: 'The pass rate of the newest run of each kind on the main branch.',
  coverage: 'The lines covered, as your CI last reported.',
  manual: 'The pass rate of the newest manual run.',
  bugs: 'Starts at 100 and drops for every open bug, the most for critical ones.',
  stability: 'Drops for every flaky test.',
  regression: 'Drops for every test that passed before and fails now.',
};

function Form({ saved, reload }: Readonly<{ saved: SavedSettings; reload: () => void }>) {
  const { org, session } = usePortal();
  const locked = !canManage(session, org);
  const [form, setForm] = useState<TestsSettings>(saved.settings);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<{ text: string; conflict: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (next: Partial<TestsSettings>) => setForm((current) => ({ ...current, ...next }));

  const number = (key: string, label: string, value: number, onChange: (n: number) => void, help: string) => (
    <TextField
      key={key} size="small" type="number" label={label} value={String(value)} disabled={locked} error={Boolean(errors[key])} helperText={errors[key] ?? help}
      onChange={(e) => onChange(Math.max(0, Math.round(Number(e.target.value))))} slotProps={{ htmlInput: { min: 0 } }}
    />
  );
  const grid = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 1.5 };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setProblem(null);
    setErrors({});
    try {
      await request(`${orgApi(org.slug)}/tests-settings`, { method: 'PUT', body: { settings: form, version: saved.version } });
      notifySuccess('Settings saved.');
      reload();
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setProblem({ text: errorMessage(error), conflict: isConflict(error) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack component="form" aria-label="Settings" spacing={1.5} onSubmit={(e) => void save(e)}>
      {locked && <Alert severity="info">Only an owner or an admin can change these.</Alert>}
      {problem && (
        <Alert severity={problem.conflict ? 'warning' : 'error'} action={problem.conflict && <Button color="inherit" onClick={reload}>Reload</Button>}>{problem.text}</Alert>
      )}
      <Card title="What counts">
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          How much each signal weighs in the score. 0 leaves it out, and a signal with nothing to go by is not counted.
        </Typography>
        <Box sx={grid}>
          {(Object.keys(SIGNALS) as SignalId[]).map((id) => number(`weights.${id}`, SIGNALS[id], form.weights[id], (n) => set({ weights: { ...form.weights, [id]: n } }), HELP[id]))}
        </Box>
        {errors.weights && <Typography variant="body2" color="error" role="alert" sx={{ mt: 1 }}>{errors.weights}</Typography>}
      </Card>
      <Card title="When a release is ready">
        <Box sx={grid}>
          {number('high', 'High from', form.high, (high) => set({ high }), 'A score from here is high confidence.')}
          {number('medium', 'Medium from', form.medium, (medium) => set({ medium }), 'A score from here is medium, and low below it.')}
          {number('minCoverage', 'Coverage a release needs (%)', form.minCoverage, (minCoverage) => set({ minCoverage }), '0 asks for none.')}
        </Box>
      </Card>
      <Card title="Bugs and keeping">
        <FormControlLabel
          control={<Switch checked={form.autoBugs} disabled={locked} onChange={(e) => set({ autoBugs: e.target.checked })} />}
          label="Raise a bug by itself when a test fails on the main branch"
        />
        <Box sx={{ ...grid, mt: 1 }}>
          {number('keepDays', 'Days to keep runs from CI', form.keepDays, (keepDays) => set({ keepDays }), '0 keeps them for ever. Bugs always stay.')}
        </Box>
      </Card>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
        {!locked && <Button type="submit" variant="contained" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>}
        {saved.updatedAt && <Typography variant="caption" color="text.secondary">Changed {formatDateTime(saved.updatedAt)} by {saved.updatedBy}</Typography>}
      </Stack>
    </Stack>
  );
}

export function Settings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<SavedSettings>(`${orgApi(org.slug)}/tests-settings`);
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="How release confidence is worked out, and what happens to results." />
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && <Form key={data.version} saved={data} reload={reload} />}
    </Stack>
  );
}
