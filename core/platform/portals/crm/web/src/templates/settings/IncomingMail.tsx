/**
 * Email settings › Incoming: emails of people the CRM knows go to their lead's Communications by themselves; here an
 * owner or admin chooses the inboxes whose unknown senders become leads (none until chosen).
 */
import { Card, errorMessage, Loading, notifySuccess, Problem, useApi, usePortal } from '@dashapp/platform-ui';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { incomingPath, saveIncoming, type IncomingMail as Settings } from '../../api.ts';

export function IncomingMail() {
  const { org } = usePortal();
  const answer = useApi<Settings>(incomingPath(org.slug));
  const [chosen, setChosen] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (answer.data) setChosen(answer.data.leadInboxes);
  }, [answer.data]);

  if (answer.error && !answer.data) return <Problem error={answer.error} retry={answer.reload} />;
  if (!answer.data) return <Loading label="Loading incoming email settings" />;
  const { canManage, inboxes, revision } = answer.data;

  const save = async () => {
    setProblem('');
    setBusy(true);
    try {
      const leadInboxes = typed.trim() ? [...chosen, typed.trim()] : chosen;
      const saved = await saveIncoming(org.slug, { leadInboxes, revision });
      setTyped('');
      notifySuccess(saved.leadInboxes.length > 0 ? 'Saved. New people who write there become leads.' : 'Saved. Nobody becomes a lead by writing.');
      answer.reload();
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Incoming emails">
      <Stack spacing={2} sx={{ alignItems: 'flex-start' }}>
        <Typography variant="body2" color="text.secondary">
          An email to an inbox connected in Integrations goes to the Communications of the lead it is from. Automatic replies and your own team are left out.
        </Typography>
        <Autocomplete
          multiple freeSolo fullWidth size="small" options={inboxes} value={chosen} disabled={!canManage}
          inputValue={typed} onInputChange={(_, v) => setTyped(v)} onChange={(_, v) => setChosen(v)}
          renderValue={(tags, getItemProps) => tags.map((tag, index) => <Chip size="small" label={tag} {...getItemProps({ index })} key={tag} />)}
          renderInput={(params) => (
            <TextField
              {...params} label="Inboxes that make new leads" error={Boolean(problem)}
              helperText={problem || 'Everybody new who writes to one of these becomes a lead. Leave it empty to only keep emails of people you know.'}
            />
          )}
        />
        {canManage && <Button variant="contained" color="inherit" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save inboxes'}</Button>}
      </Stack>
    </Card>
  );
}
