/** Public links to a team's chart: make one, copy it while it is shown, and revoke those that still work. */
import { errorMessage, FormCheckbox, FormDialog, formatDate, FormSelect, FormText, rules, StatusChip, useApi, useSchemaForm, y } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrDelete, hrPost, text, type Rec } from '../api.ts';
import { Loaded } from '../common.tsx';
import { teamPath } from './seat.ts';

export type Share = {
  id: string; label: string; pay: boolean; scorecard: boolean; status: string; url: string | null; createdBy: string; createdAt: string; expiresAt: string | null;
};

const LASTS = [{ value: '7', label: 'A week' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '365', label: 'A year' }];
const STATUS: Record<string, string> = { active: 'Works', expired: 'Expired', revoked: 'Revoked' };

const shareSchema = y.object({
  label: rules.text(80),
  pay: y.boolean().required(),
  scorecard: y.boolean().required(),
  expiresInDays: y.number().nullable().default(null),
});

const shows = (s: Share) => ['Seats and names', s.pay && 'pay', s.scorecard && 'scorecards'].filter(Boolean).join(', ');

export function ShareDialog({ org, team, onClose }: Readonly<{ org: string; team: Rec; onClose: () => void }>) {
  const state = useApi<{ shares: Share[] }>(`${teamPath(org, team.id)}/shares`);
  const [made, setMade] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const form = useSchemaForm(shareSchema, {
    defaultValues: { label: '', pay: false, scorecard: false, expiresInDays: '30' },
    onSubmit: async (values) => {
      const share = await hrPost<Share>(org, `org/teams/${encodeURIComponent(team.id)}/shares`, values);
      setMade(share.url);
      setNote(null);
      form.reset();
      state.reload();
    },
  });
  const copy = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      setNote({ ok: true, text: 'Link copied.' });
    } catch {
      setNote({ ok: false, text: 'Could not copy it. Select the link and copy it.' });
    }
  };
  const revoke = async (share: Share) => {
    setNote(null);
    try {
      await hrDelete(org, `org/shares/${encodeURIComponent(share.id)}`);
      setNote({ ok: true, text: 'The link no longer works.' });
      state.reload();
    } catch (e) {
      setNote({ ok: false, text: errorMessage(e) });
    }
  };
  return (
    <FormDialog title={`Share ${text(team, 'name')}`} submitLabel="Make a link" form={form} onClose={onClose}
      description="Anyone with the link sees this team’s seats and who sits in them, without signing in. Notes are never shown.">
      <FormText name="label" label="Who it is for" />
      <FormSelect name="expiresInDays" label="Works for" options={LASTS} none="Until it is revoked" />
      <Box>
        <FormCheckbox name="scorecard" label="Show scorecards (key results and their measures)" />
        <FormCheckbox name="pay" label="Show pay" />
      </Box>
      {form.watch('pay') && <Alert severity="warning">Anyone who gets this link can read what each seat pays and costs.</Alert>}
      {made && (
        <Alert severity="success">
          <Typography variant="body2">Copy the link now: it is not shown again.</Typography>
          <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'center' }}>
            <TextField size="small" fullWidth label="The link" value={made} slotProps={{ htmlInput: { readOnly: true } }} onFocus={(e) => e.target.select()} />
            <Button color="inherit" onClick={() => void copy(made)}>Copy</Button>
          </Stack>
        </Alert>
      )}
      {note && <Alert severity={note.ok ? 'success' : 'error'}>{note.text}</Alert>}
      <Loaded state={state}>
        {({ shares }) => shares.length === 0 ? <Typography variant="body2" color="text.secondary">No links yet.</Typography> : (
          <Stack component="ul" spacing={1} aria-label="Links" sx={{ m: 0, p: 0, listStyle: 'none' }}>
            {shares.map((s) => (
              <Stack key={s.id} component="li" direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{s.label || 'Link without a name'}</Typography>
                  <Typography variant="caption" color="text.secondary" component="div">
                    {`${shows(s)} · made ${formatDate(s.createdAt)} by ${s.createdBy} · ${s.expiresAt ? `until ${formatDate(s.expiresAt)}` : 'no end date'}`}
                  </Typography>
                </Box>
                <StatusChip label={STATUS[s.status] ?? s.status} tone={s.status === 'active' ? 'good' : 'neutral'} />
                {s.status === 'active' && <Button size="small" color="error" aria-label={`Revoke ${s.label || 'the link without a name'}`} onClick={() => void revoke(s)}>Revoke</Button>}
              </Stack>
            ))}
          </Stack>
        )}
      </Loaded>
    </FormDialog>
  );
}
