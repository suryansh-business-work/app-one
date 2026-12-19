/** How the competitors are scored, how often they refresh, and what a search for new ones looks for. */
import { Card, SliderField, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Loading, Problem, useRun } from '../common.tsx';
import { PART_NAMES, PARTS, saveSetup, setupPath, type Setup } from './api.ts';

const KINDS: Record<string, string> = { places: 'places search', web: 'web search', email: 'email check' };

export function Settings({ onSaved }: Readonly<{ onSaved: () => void }>) {
  const { org } = usePortal();
  const setup = useApi<Setup>(setupPath(org.slug));
  const [edit, setEdit] = useState<Partial<Setup>>({});
  const [busy, run] = useRun();
  if (!setup.data) return setup.error ? <Problem error={setup.error} retry={setup.reload} /> : <Loading />;
  const s = { ...setup.data, ...edit };
  const put = (more: Partial<Setup>) => setEdit({ ...edit, ...more });
  const nothing = PARTS.every((p) => s.weights[p] === 0);
  const days = s.refreshDays >= 1 && s.refreshDays <= 30;
  const save = async () => {
    if (await run(() => saveSetup(org.slug, s), 'Settings saved.')) onSaved();
  };
  return (
    <Stack spacing={2}>
      <Card title="How much each part counts">
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, columnGap: 4 }}>
          {PARTS.map((p) => (
            <SliderField key={p} label={PART_NAMES[p]} value={s.weights[p]} min={0} max={10} unit="" onChange={(n) => put({ weights: { ...s.weights, [p]: n } })} />
          ))}
        </Box>
        {nothing && <Typography variant="body2" color="error">At least one part has to count.</Typography>}
      </Card>
      <Card title="Refresh">
        <Stack spacing={2}>
          <Typography variant="body2">
            {s.connected.length > 0 ? `Connected: ${s.connected.map((k) => KINDS[k] ?? k).join(', ')}.` : 'No search is connected. Connect one in the Integrations portal; figures written down by hand work without it.'}
          </Typography>
          <FormControlLabel control={<Switch checked={s.auto} onChange={(e) => put({ auto: e.target.checked })} />} label="Refresh competitors by itself" />
          <TextField type="number" size="small" label="Days between two refreshes" value={s.refreshDays} onChange={(e) => put({ refreshDays: Math.trunc(Number(e.target.value)) })} error={!days} helperText="From 1 to 30" sx={{ maxWidth: 260 }} />
        </Stack>
      </Card>
      <Card title="Finding new ones">
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
          <TextField size="small" label="What you are" value={s.what} onChange={(e) => put({ what: e.target.value })} helperText="For example: yoga studios" slotProps={{ htmlInput: { maxLength: 120 } }} />
          <TextField size="small" label="Where you are" value={s.area} onChange={(e) => put({ area: e.target.value })} helperText="City or area" slotProps={{ htmlInput: { maxLength: 120 } }} />
        </Stack>
      </Card>
      <Box><Button variant="contained" disabled={busy || nothing || !days} onClick={() => void save()}>Save settings</Button></Box>
    </Stack>
  );
}
