/** The organization's rules for AI apps. Everybody may read them; owners and admins change them. */
import {
  ApiError, canManage, Card, errorMessage, formatDateTime, Loading, notifyError, notifySuccess, notifyWarning, Problem, SectionHeader, t, useApi, usePortal,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import { api, saveRules, type ConnectInfo, type Rules, type ToolList } from './api.ts';
import { PortalTicks } from './parts.tsx';
import { rowsOf } from './Tools.tsx';

/** A list people type or pick. What stands in the box counts too, so a forgotten Enter loses nothing. */
function Words({ label, value, options = [], help, error, disabled, onChange }: Readonly<{
  label: string; value: string[]; options?: string[]; help: string; error?: string; disabled: boolean; onChange: (next: string[]) => void;
}>) {
  return (
    <Autocomplete
      multiple freeSolo autoSelect filterSelectedOptions disabled={disabled} options={options} value={value} onChange={(_, next) => onChange(next)}
      renderInput={(params) => <TextField {...params} size="small" label={label} error={Boolean(error)} helperText={error ?? help} />}
    />
  );
}

function Form({ saved, portals, tools, onSaved }: Readonly<{ saved: Rules; portals: ConnectInfo['portals']; tools: string[]; onSaved: (next: Rules) => void }>) {
  const { org, session } = usePortal();
  const fixed = !canManage(session, org);
  const [rules, setRules] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<Rules>) => setRules((r) => ({ ...r, ...change }));
  // A portal this person cannot open may be in the rules too: it stays there.
  const known = [...portals.map(({ id, name }) => ({ id, name })), ...(rules.portals ?? []).filter((id) => !portals.some((p) => p.id === id)).map((id) => ({ id, name: id }))];

  const save = async () => {
    setBusy(true);
    setErrors({});
    const { savedBy: _by, savedAt: _at, ...body } = rules;
    try {
      onSaved(await saveRules(org.slug, body));
      notifySuccess(t('Saved. The portals follow the new rules within seconds.'));
    } catch (e) {
      const current = e instanceof ApiError && e.status === 409 ? (e.body as { current?: Rules }).current : undefined;
      if (current) {
        onSaved(current);
        notifyWarning(t('Someone else changed the rules. These are the latest: make your change again.'));
      } else {
        if (e instanceof ApiError) setErrors(e.fields);
        notifyError(errorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack spacing={2}>
      {fixed && <Alert severity="info">{t('Only the owners and admins of {{org}} change these rules.', { org: org.name })}</Alert>}
      <Card title={t('Use')}>
        <Stack spacing={1.5}>
          <div>
            <FormControlLabel control={<Switch checked={rules.enabled} disabled={fixed} onChange={(_, enabled) => set({ enabled })} />} label={t('AI apps may be used')} />
            <FormHelperText>{t('Off stops every connected app and token at once. They work again when you turn this on.')}</FormHelperText>
          </div>
          <div>
            <FormControlLabel control={<Switch checked={rules.readOnly} disabled={fixed} onChange={(_, readOnly) => set({ readOnly })} />} label={t('Only read')} />
            <FormHelperText>{t('No app can change anything, whatever a person allowed it.')}</FormHelperText>
          </div>
          <FormControl disabled={fixed}>
            <FormLabel id="who-label">{t('Who may use AI apps')}</FormLabel>
            <RadioGroup aria-labelledby="who-label" value={rules.who} onChange={(_, who) => set({ who: who as Rules['who'] })}>
              <FormControlLabel value="admins" control={<Radio size="small" />} label={t('Owners and admins')} />
              <FormControlLabel value="everyone" control={<Radio size="small" />} label={t('Everybody in the organization')} />
            </RadioGroup>
            <FormHelperText sx={{ mx: 0 }}>{t('Each person still gets only what they may see and do in a portal themselves.')}</FormHelperText>
          </FormControl>
          <TextField size="small" type="number" label={t('Calls per hour')} value={rules.perHour} disabled={fixed} onChange={(e) => set({ perHour: Number(e.target.value) })} error={Boolean(errors.perHour)} helperText={errors.perHour ?? t('For one person in one portal.')} sx={{ maxWidth: 260 }} slotProps={{ htmlInput: { min: 10, max: 20000 } }} />
        </Stack>
      </Card>
      <Card title={t('Portals')}>
        <FormControl disabled={fixed}>
          <RadioGroup aria-label={t('Portals')} value={rules.portals ? 'some' : 'all'} onChange={(_, v) => set({ portals: v === 'all' ? null : portals.map((p) => p.id) })}>
            <FormControlLabel value="all" control={<Radio size="small" />} label={t('Every portal, also new ones')} />
            <FormControlLabel value="some" control={<Radio size="small" />} label={t('Only these')} />
          </RadioGroup>
        </FormControl>
        {rules.portals && <PortalTicks legend={t('AI apps may use')} portals={known} value={rules.portals} onChange={(next) => set({ portals: next })} error={errors.portals} disabled={fixed} />}
      </Card>
      <Card title={t('Limits')}>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Words
            label={t('Tools that are off')} value={rules.blockedTools} options={tools} disabled={fixed} error={errors.blockedTools} onChange={(blockedTools) => set({ blockedTools })}
            help={t('Such as crm.delete_record, or *.delete_record for every portal. Press Enter after each.')}
          />
          <Words
            label={t('AI apps that may connect')} value={rules.trustedHosts} options={['claude.ai', 'chatgpt.com', 'cursor', 'vscode.dev', 'localhost']} disabled={fixed} error={errors.trustedHosts} onChange={(trustedHosts) => set({ trustedHosts })}
            help={t('The address an app signs in through, such as claude.ai, or localhost for apps on your own computer. Empty: any app a person allows.')}
          />
        </Stack>
      </Card>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
        {!fixed && <Button variant="contained" color="inherit" disabled={busy} onClick={() => void save()}>{busy ? t('Saving…') : t('Save')}</Button>}
        <Typography variant="caption" color="text.secondary">
          {saved.savedBy && saved.savedAt ? t('Last changed by {{person}}, {{when}}.', { person: saved.savedBy, when: formatDateTime(saved.savedAt) }) : t('These are the rules every organization starts with.')}
        </Typography>
      </Stack>
    </Stack>
  );
}

export function Settings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const rules = useApi<Rules>(api(org.slug, 'settings'));
  const portals = useApi<ConnectInfo>(api(org.slug, 'connect'));
  const list = useApi<ToolList>(api(org.slug, 'tools')).data;
  const [newest, setNewest] = useState<Rules | null>(null);
  const tools = useMemo(() => (list ? rowsOf(list, []).filter((r) => r.tool.kind !== 'read').map((r) => r.key) : []), [list]);
  const saved = newest ?? rules.data;
  const error = rules.error ?? portals.error;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={t('What AI apps may do in {{org}}. These rules hold for every person, app and token.', { org: org.name })} />
      {error && <Problem error={error} retry={() => { rules.reload(); portals.reload(); }} />}
      {!error && (!saved || !portals.data) && <Loading />}
      {saved && portals.data && <Form key={`${saved.version}-${saved.savedAt}`} saved={saved} portals={portals.data.portals} tools={tools} onSaved={setNewest} />}
    </Stack>
  );
}
