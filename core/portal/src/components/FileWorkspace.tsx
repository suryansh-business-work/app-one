import Edit from '@mui/icons-material/Edit';
import OpenInNew from '@mui/icons-material/OpenInNew';
import Save from '@mui/icons-material/Save';
import { Alert, Box, Button, Paper, Skeleton, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { api, useApi, vscodeUrl, type FileContent } from '../api.ts';
import { monoFont } from '../theme.ts';
import { Markdown } from './Markdown.tsx';

/** Shows a repository file and lets the user edit and save it. */
export function FileWorkspace({ path, onSaved }: { path: string; onSaved?: () => void }) {
  const { data: file, error, loading, setData, reload } = useApi<FileContent>(`/file?path=${encodeURIComponent(path)}`);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    setDraft(null);
    setSaveError(null);
    setSavedAt(null);
  }, [path]);

  const dirty = draft !== null && file !== null && draft !== file.content;

  const save = async () => {
    if (!file || draft === null || saving) return;
    setSaving(true);
    try {
      const saved = await api<FileContent>('/file', { method: 'PUT', body: { path: file.path, content: draft, baseHash: file.hash } });
      setData(saved);
      setDraft(null);
      setSaveError(null);
      setSavedAt(Date.now());
      onSaved?.();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 's') {
      event.preventDefault();
      void save();
    }
  };

  if (loading && !file) return <Skeleton variant="rounded" height={480} />;
  if (error || !file) return <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>;

  const isMarkdown = file.path.endsWith('.md');

  return (
    <Paper variant="outlined" sx={{ p: 2 }} onKeyDown={onKeyDown}>
      <Stack direction="row" spacing={1} sx={{ mb: 2, alignItems: 'center', flexWrap: 'wrap' }}>
        <Typography variant="subtitle2" color="text.secondary" sx={{ flexGrow: 1, fontFamily: monoFont }}>
          {file.path}{dirty ? ' • unsaved' : ''}
        </Typography>
        <Button size="small" startIcon={<OpenInNew />} href={vscodeUrl(file.absolutePath)}>Open in VS Code</Button>
        {draft === null ? (
          <Button size="small" variant="contained" startIcon={<Edit />} onClick={() => setDraft(file.content)}>Edit</Button>
        ) : (
          <>
            <Button size="small" onClick={() => { setDraft(null); setSaveError(null); }} disabled={saving}>Cancel</Button>
            <Button size="small" variant="contained" startIcon={<Save />} onClick={() => void save()} disabled={!dirty || saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </>
        )}
      </Stack>
      {saveError && (
        <Alert severity="error" sx={{ mb: 2 }} action={saveError.includes('changed') ? <Button onClick={() => { setDraft(null); void reload(); }}>Reload</Button> : undefined}>
          {saveError}
        </Alert>
      )}
      {savedAt && draft === null && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSavedAt(null)}>Saved.</Alert>}
      {draft !== null ? (
        <TextField
          multiline fullWidth minRows={24} value={draft} onChange={(event) => setDraft(event.target.value)}
          slotProps={{ htmlInput: { 'aria-label': `Edit ${file.path}`, spellCheck: false, style: { fontFamily: monoFont, fontSize: 13 } } }}
        />
      ) : isMarkdown ? (
        <Markdown content={file.content} />
      ) : (
        <Box component="pre" sx={{ m: 0, p: 2, overflowX: 'auto', borderRadius: 1, bgcolor: 'action.hover', fontFamily: monoFont, fontSize: 13 }}>
          {file.content}
        </Box>
      )}
    </Paper>
  );
}
