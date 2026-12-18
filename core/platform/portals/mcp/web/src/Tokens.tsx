/** Personal tokens, for apps and scripts that cannot open a sign-in page. A token is shown once. */
import { check, FormDialog, SectionHeader, t, useApi, usePortal, z } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { api, makeToken, type ConnectInfo, type NewToken } from './api.ts';
import { ConnectionTable } from './Connections.tsx';
import { CopyText, PortalTicks } from './parts.tsx';

const schema = () => z.object({
  name: z.string().trim().min(2, t('Say what it is for.')).max(60, t('At most 60 letters.')),
  portals: z.array(z.string()).min(1, t('Choose at least one portal.')),
  write: z.boolean(),
  days: z.number(),
});

function NewTokenDialog({ info, onClose, onMade }: Readonly<{ info: ConnectInfo; onClose: () => void; onMade: (token: string) => void }>) {
  const { org } = usePortal();
  const [draft, setDraft] = useState<NewToken>({ name: '', portals: [], write: false, days: 30 });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (change: Partial<NewToken>) => setDraft((d) => ({ ...d, ...change }));
  return (
    <FormDialog
      title={t('New token')}
      description={t('The token works as you, in {{org}} and only in the portals you tick.', { org: org.name })}
      submitLabel={t('Make token')}
      busyLabel={t('Making…')}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(schema(), draft);
        if (!checked.ok) return { fields: checked.errors };
        setErrors({});
        onMade((await makeToken(org.slug, checked.value)).token);
      }}
    >
      <TextField size="small" fullWidth autoFocus required label={t('Name')} value={draft.name} onChange={(e) => set({ name: e.target.value })} error={Boolean(errors.name)} helperText={errors.name ?? t('What it is for, such as “Weekly report script”.')} />
      <PortalTicks legend={t('Portals')} portals={info.portals} value={draft.portals} onChange={(portals) => set({ portals })} error={errors.portals} />
      <div>
        <FormControlLabel control={<Switch checked={draft.write} disabled={info.readOnly} onChange={(_, write) => set({ write })} />} label={t('It may also change data')} />
        <FormHelperText error={Boolean(errors.write)}>{errors.write ?? (info.readOnly ? t('{{org}} lets AI apps only read.', { org: org.name }) : t('Leave this off when it only has to read.'))}</FormHelperText>
      </div>
      <TextField select size="small" label={t('Works for')} value={draft.days} onChange={(e) => set({ days: Number(e.target.value) })} error={Boolean(errors.days)} helperText={errors.days} sx={{ maxWidth: 220 }}>
        {info.days.map((d) => <MenuItem key={d} value={d}>{t('{{days}} days', { days: d })}</MenuItem>)}
      </TextField>
    </FormDialog>
  );
}

export function Tokens({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const info = useApi<ConnectInfo>(api(org.slug, 'connect')).data;
  const [making, setMaking] = useState(false);
  const [token, setToken] = useState('');
  const [made, setMade] = useState(0);
  const closed = !info || info.portals.every((p) => p.problem);
  const why = closed && info?.portals[0]?.problem;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description={t('For scripts and apps that cannot open a sign-in page. Most AI apps do not need one: use “Connect an AI app”.')}
        actions={<Button variant="contained" color="inherit" disabled={closed} onClick={() => setMaking(true)}>{t('New token')}</Button>}
      />
      {why && <Alert severity="info">{why}</Alert>}
      <ConnectionTable key={made} kind="token" label={t('Personal tokens')} empty={t('No tokens yet.')} />
      {making && info && (
        <NewTokenDialog
          info={info}
          onClose={() => setMaking(false)}
          onMade={(secret) => { setMaking(false); setToken(secret); setMade((n) => n + 1); }}
        />
      )}
      {token && (
        <Dialog open fullWidth maxWidth="sm" aria-labelledby="token-title">
          <DialogTitle id="token-title">{t('Your new token')}</DialogTitle>
          <DialogContent dividers>
            <Stack spacing={1.5}>
              <Alert severity="warning">{t('Copy it now. It is shown only this once.')}</Alert>
              <CopyText label={t('Token')} text={token} />
              <Typography variant="body2" color="text.secondary">{t('Send it with every call, in this header:')}</Typography>
              <CopyText label={t('Header')} text={`Authorization: Bearer ${token}`} />
              <Typography variant="body2" color="text.secondary">{t('Anyone who has it can work as you. If it gets lost or seen, stop it on this page.')}</Typography>
            </Stack>
          </DialogContent>
          <DialogActions><Button variant="contained" color="inherit" onClick={() => setToken('')}>{t('I have copied it')}</Button></DialogActions>
        </Dialog>
      )}
    </Stack>
  );
}
