/** Personal tokens, for apps and scripts that cannot open a sign-in page. A token is shown once. */
import { FormDialog, FormField, FormSelect, FormSwitch, FormText, msg, rules, SectionHeader, t, useApi, usePortal, useSchemaForm, y } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { api, makeToken, type ConnectInfo } from './api.ts';
import { ConnectionTable } from './Connections.tsx';
import { CopyText, PortalTicks } from './parts.tsx';

const TOKEN = y.object({
  name: rules.text(60).required(msg('Say what it is for.')).min(2, msg('Say what it is for.')),
  portals: y.array(y.string().defined()).defined().min(1, msg('Choose at least one portal.')),
  write: y.boolean().default(false),
  days: y.number().required(),
});

function NewTokenDialog({ info, onClose, onMade }: Readonly<{ info: ConnectInfo; onClose: () => void; onMade: (token: string) => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(TOKEN, {
    defaultValues: { name: '', portals: [], write: false, days: 30 },
    onSubmit: async (values) => onMade((await makeToken(org.slug, values)).token),
  });
  return (
    <FormDialog
      title={t('New token')}
      description={t('The token works as you, in {{org}} and only in the portals you tick.', { org: org.name })}
      submitLabel={t('Make token')}
      busyLabel={t('Making…')}
      onClose={onClose}
      form={form}
    >
      <FormText name="name" label={t('Name')} required autoFocus hint={t('What it is for, such as “Weekly report script”.')} />
      <FormField<string[]> name="portals">{({ value, onChange, error }) => <PortalTicks legend={t('Portals')} portals={info.portals} value={value} onChange={onChange} error={error} />}</FormField>
      <FormSwitch
        name="write" label={t('It may also change data')} disabled={info.readOnly}
        hint={info.readOnly ? t('{{org}} lets AI apps only read.', { org: org.name }) : t('Leave this off when it only has to read.')}
      />
      <FormSelect name="days" label={t('Works for')} sx={{ maxWidth: 220 }}>
        {info.days.map((d) => <MenuItem key={d} value={d}>{t('{{days}} days', { days: d })}</MenuItem>)}
      </FormSelect>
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
