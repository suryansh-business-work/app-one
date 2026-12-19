/** Public links to a team's chart: make one, copy it while it is shown, and revoke those that still work. */
import { check, errorMessage, FormDialog, formatDate, StatusChip, useApi, z } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrDelete, hrPost, text, type Rec } from '../api.ts';
import { Choice, Field, Loaded } from '../common.tsx';
import { teamPath } from './seat.ts';

export type Share = {
  id: string; label: string; pay: boolean; scorecard: boolean; status: string; url: string | null; createdBy: string; createdAt: string; expiresAt: string | null;
};

const LASTS: Array<[string, string]> = [['7', 'A week'], ['30', '30 days'], ['90', '90 days'], ['365', 'A year'], ['', 'Until it is revoked']];
const STATUS: Record<string, string> = { active: 'Works', expired: 'Expired', revoked: 'Revoked' };

const shareSchema = z
  .object({ label: z.string().trim().max(80, 'At most 80 characters'), pay: z.boolean(), scorecard: z.boolean(), days: z.string() })
  .transform(({ days, ...v }) => ({ ...v, expiresInDays: days ? Number(days) : null }));

const shows = (s: Share) => ['Seats and names', s.pay && 'pay', s.scorecard && 'scorecards'].filter(Boolean).join(', ');

export function ShareDialog({ org, team, onClose }: Readonly<{ org: string; team: Rec; onClose: () => void }>) {
  const state = useApi<{ shares: Share[] }>(`${teamPath(org, team.id)}/shares`);
  const [value, setValue] = useState({ label: '', pay: false, scorecard: false, days: '30' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [made, setMade] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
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
    <FormDialog title={`Share ${text(team, 'name')}`} submitLabel="Make a link" onClose={onClose} onFieldErrors={setErrors}
      description="Anyone with the link sees this team’s seats and who sits in them, without signing in. Notes are never shown."
      onSubmit={async () => {
        const result = check(shareSchema, value);
        setErrors(result.errors);
        if (!result.ok) return;
        const share = await hrPost<Share>(org, `org/teams/${encodeURIComponent(team.id)}/shares`, result.value);
        setMade(share.url);
        setNote(null);
        setValue({ label: '', pay: false, scorecard: false, days: '30' });
        state.reload();
      }}>
      <Field label="Who it is for" value={value.label} onChange={(label) => setValue({ ...value, label })} error={errors.label} maxLength={80} />
      <Choice label="Works for" value={value.days} onChange={(days) => setValue({ ...value, days })} options={LASTS} error={errors.expiresInDays} />
      <Box>
        <FormControlLabel label="Show scorecards (key results and their measures)" control={<Checkbox checked={value.scorecard} onChange={(e) => setValue({ ...value, scorecard: e.target.checked })} />} />
        <FormControlLabel label="Show pay" control={<Checkbox checked={value.pay} onChange={(e) => setValue({ ...value, pay: e.target.checked })} />} />
      </Box>
      {value.pay && <Alert severity="warning">Anyone who gets this link can read what each seat pays and costs.</Alert>}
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
