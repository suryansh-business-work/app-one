import { Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, FormControlLabel, Radio, RadioGroup, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { api, type JobDetail } from '../../api.ts';
import { monoFont } from '../../theme.ts';

type Project = Pick<JobDetail, 'id' | 'displayName' | 'projectDir' | 'status' | 'projectExists' | 'insideApps'>;
type Props = Readonly<{ project: Project | null; onClose: () => void; onDeleted: (result: { folderDeleted: boolean }) => void }>;

/** Confirms project deletion: remove from the portal only, or also delete the folder (apps/ only, after typing the name). */
export function DeleteProjectDialog({ project, onClose, onDeleted }: Props) {
  const [mode, setMode] = useState<'list' | 'folder'>('list');
  const [confirmName, setConfirmName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!project) return null;
  const canDeleteFolder = project.projectExists && project.insideApps;
  const deleteFolder = mode === 'folder' && canDeleteFolder;
  const nameMatches = confirmName === project.displayName;
  const actionLabel = deleteFolder ? 'Delete project and folder' : 'Remove project';

  const close = () => {
    setMode('list');
    setConfirmName('');
    setError(null);
    onClose();
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api<{ folderDeleted: boolean }>(`/jobs/${project.id}`, { method: 'DELETE', body: { deleteFolder, confirmName: deleteFolder ? confirmName : undefined } });
      setMode('list');
      setConfirmName('');
      onDeleted(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={busy ? undefined : close} fullWidth maxWidth="sm" aria-labelledby="delete-project-title">
      <DialogTitle id="delete-project-title">Delete “{project.displayName}”?</DialogTitle>
      <DialogContent>
        {project.status === 'running' ? (
          <Alert severity="warning">Cancel the create-app run before deleting this project.</Alert>
        ) : (
          <Stack spacing={2.5}>
            <RadioGroup value={mode} onChange={(event) => setMode(event.target.value as 'list' | 'folder')}>
              <FormControlLabel value="list" control={<Radio size="small" />} label="Remove from the portal only (keep the folder on disk)" />
              <FormControlLabel value="folder" disabled={!canDeleteFolder} control={<Radio size="small" />} label="Also delete the project folder and all its files" />
            </RadioGroup>
            {!canDeleteFolder && (
              <DialogContentText variant="body2">
                {project.projectExists ? 'This folder is outside apps/, so the portal will not delete it. Remove it manually if you need to.' : 'The project folder no longer exists.'}
              </DialogContentText>
            )}
            <Typography variant="caption" color="text.secondary" sx={{ fontFamily: monoFont, wordBreak: 'break-all' }}>{project.projectDir}</Typography>
            {deleteFolder && (
              <>
                <Alert severity="error">This permanently deletes the folder, including uncommitted code. It cannot be undone.</Alert>
                <TextField
                  label={`Type ${project.displayName} to confirm`} value={confirmName} onChange={(event) => setConfirmName(event.target.value)} autoFocus
                  error={confirmName !== '' && !nameMatches} slotProps={{ htmlInput: { autoComplete: 'off', spellCheck: false } }}
                />
              </>
            )}
            <DialogContentText variant="body2">The run log and saved settings for this project, including its Postal API key, are deleted from the portal.</DialogContentText>
            <DialogContentText variant="body2">Its portal databases (CRM leads, variables, posts, templates and the tracking plan) are deleted too. Databases on a custom MongoDB server are left untouched.</DialogContentText>
          </Stack>
        )}
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={busy}>Cancel</Button>
        <Button
          variant="contained" color="error" onClick={() => void submit()}
          disabled={busy || project.status === 'running' || (deleteFolder && !nameMatches)}
        >
          {busy ? 'Deleting…' : actionLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
