import { Alert, Button, Card, CardContent, FormControl, FormControlLabel, FormHelperText, FormLabel, MenuItem, Radio, RadioGroup, Skeleton, Stack, Switch, TextField, Typography } from '@mui/material';
import { useEffect, useState, type SyntheticEvent } from 'react';
import { api, useApi, type Settings } from '../api.ts';

const PERMISSION_HELP: Record<Settings['claudePermissionMode'], string> = {
  auto: 'Recommended. Claude runs safe actions and a classifier blocks risky ones.',
  acceptEdits: 'Claude can edit files but shell commands (npm install, builds) are denied, so scaffolding may stop early.',
  bypassPermissions: 'Dangerous: Claude runs every command without checks. Use only on a disposable machine.',
};

export function SettingsForm() {
  const { data, error } = useApi<Settings>('/settings');
  const [form, setForm] = useState<Settings | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data) setForm(data);
  }, [data]);

  if (error) return <Alert severity="error">{error}</Alert>;
  if (!form) return <Skeleton variant="rounded" height={360} />;

  const update = <K extends keyof Settings>(key: K, value: Settings[K]) => setForm({ ...form, [key]: value });

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      setForm(await api<Settings>('/settings', { method: 'PUT', body: form }));
      setStatus({ ok: true, message: 'Settings saved.' });
    } catch (err) {
      setStatus({ ok: false, message: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent component="form" onSubmit={(event: SyntheticEvent) => void submit(event)}>
        <Typography variant="h6" component="h3" sx={{ mb: 2.5 }}>Create-app skill</Typography>
        <Stack spacing={2.5}>
          <FormControl>
            <FormLabel>Default agent</FormLabel>
            <RadioGroup row value={form.defaultAgent} onChange={(event) => update('defaultAgent', event.target.value as Settings['defaultAgent'])}>
              <FormControlLabel value="claude" control={<Radio />} label="Claude Code" />
              <FormControlLabel value="codex" control={<Radio />} label="Codex" />
            </RadioGroup>
          </FormControl>
          <TextField
            select label="Claude permission mode" value={form.claudePermissionMode}
            onChange={(event) => update('claudePermissionMode', event.target.value as Settings['claudePermissionMode'])}
            helperText={PERMISSION_HELP[form.claudePermissionMode]}
          >
            <MenuItem value="auto">Auto</MenuItem>
            <MenuItem value="acceptEdits">Accept edits only</MenuItem>
            <MenuItem value="bypassPermissions">Bypass permissions</MenuItem>
          </TextField>
          <TextField label="Claude CLI path" value={form.claudeBinary} onChange={(event) => update('claudeBinary', event.target.value)} helperText="Leave empty to detect it from PATH or the VS Code extension." />
          <TextField label="Codex CLI path" value={form.codexBinary} onChange={(event) => update('codexBinary', event.target.value)} helperText="Leave empty to detect it from PATH or the VS Code extension." />
          <FormControl>
            <FormControlLabel control={<Switch checked={form.autoPublish} onChange={(event) => update('autoPublish', event.target.checked)} />} label="Auto publish" />
            <FormHelperText sx={{ mx: 0 }}>
              After a successful create or prompt run, sync the app's GitHub environments, commit apps/&lt;name&gt; and push it to the release branch. CI then checks the app and sends test builds to Google Play internal testing and TestFlight. The repository must be on that branch (staging by default).
            </FormHelperText>
          </FormControl>
          {status && <Alert severity={status.ok ? 'success' : 'error'}>{status.message}</Alert>}
          <Stack direction="row">
            <Button type="submit" variant="contained" disabled={busy}>{busy ? 'Saving…' : 'Save settings'}</Button>
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}
