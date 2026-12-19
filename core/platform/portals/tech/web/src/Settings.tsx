/**
 * Settings, one tab per area: how account deletions go and how long sign-ins are kept (owners and admins), the signed-in
 * person's own table API token. dashapp's platform team also gets what runs for everyone: rate limiting, how long
 * sign-in tokens last and the backup schedule; the server sends those sections to nobody else.
 */
import { Card, check, formatDateTime, SectionHeader, useApi, usePortal, z } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import {
  revokeToken, rotateToken, saveSettings, settingsPath, tableUrl, tokenPath,
  type AuthSettings, type BackupSettings, type DeletionSettings, type RateLimitSettings, type Settings as All, type SettingsAnswer, type SignInSettings, type StatusPageSettings, type TokenInfo,
} from './api.ts';
import { Loading, message, Problem } from './common.tsx';
import { authSettingsSchema, backupSettingsSchema, deletionSettingsSchema, rateLimitSettingsSchema, signInSettingsSchema, statusPageSettingsSchema } from './schemas.ts';

const TABS = [['rate-limits', 'Rate limiting'], ['authentication', 'Authentication'], ['status-page', 'Status page'], ['deletions', 'Account deletions'], ['sign-ins', 'Sign-ins'], ['backups', 'Backups'], ['table-api', 'Table API']] as const;
type TabId = (typeof TABS)[number][0];

export function Settings({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const data = useApi<SettingsAnswer>(settingsPath(org.slug));
  const [picked, setTab] = useState<TabId | null>(null);
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const { settings, canManage: manage } = data.data!;
  const tabs = TABS.filter(([id]) => id === 'table-api' || settings[id]);
  const tab = picked ?? tabs[0]![0];
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="How the organization's technical settings are set. Each tab saves on its own." />
      <Tabs value={tab} onChange={(_, v: TabId) => setTab(v)} variant="scrollable" allowScrollButtonsMobile>
        {tabs.map(([id, label]) => <Tab key={id} value={id} label={label} />)}
      </Tabs>
      {tab !== 'table-api' && !manage && <Alert severity="info">Only the organization&apos;s owners and admins change these settings.</Alert>}
      {tab === 'rate-limits' && <RateLimitForm initial={settings['rate-limits']!} disabled={!manage} onSaved={data.reload} />}
      {tab === 'authentication' && <AuthForm initial={settings.authentication!} disabled={!manage} onSaved={data.reload} />}
      {tab === 'status-page' && <StatusPageForm initial={settings['status-page']!} disabled={!manage} onSaved={data.reload} />}
      {tab === 'deletions' && <DeletionForm initial={settings.deletions!} disabled={!manage} onSaved={data.reload} />}
      {tab === 'sign-ins' && <SignInForm initial={settings['sign-ins']!} disabled={!manage} onSaved={data.reload} />}
      {tab === 'backups' && <BackupForm initial={settings.backups!} disabled={!manage} onSaved={data.reload} />}
      {tab === 'table-api' && <TableApi />}
    </Stack>
  );
}

/** A settings card with a Save button: checks `draft` with `schema`, then saves `section`. */
function SectionForm<K extends keyof All, D>({
  section, title, draft, schema, disabled, onSaved, setErrors, children,
}: Readonly<{
  section: K;
  title: string;
  draft: D;
  schema: z.ZodType<All[K]>;
  disabled: boolean;
  onSaved: () => void;
  setErrors: (e: Record<string, string>) => void;
  children: ReactNode;
}>) {
  const { org } = usePortal();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const save = async () => {
    const checked = check(schema, draft);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      await saveSettings(org.slug, section, checked.value);
      setNotice({ tone: 'success', text: 'Settings saved.' });
      onSaved();
    } catch (e) {
      setNotice({ tone: 'error', text: message(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={title}>
      <Stack spacing={1.5} sx={{ maxWidth: 560 }}>
        {children}
        {notice && <Alert severity={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Alert>}
        <Box>
          <Button variant="contained" color="inherit" disabled={disabled || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
        </Box>
      </Stack>
    </Card>
  );
}

function RateLimitForm({ initial, disabled, onSaved }: Readonly<{ initial: RateLimitSettings; disabled: boolean; onSaved: () => void }>) {
  const [draft, setDraft] = useState({ ...initial, exemptRoles: initial.exemptRoles.join(', '), logDays: String(initial.logDays), alertAfter: String(initial.alertAfter) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const body = { ...draft, exemptRoles: draft.exemptRoles.split(',').map((r) => r.trim()).filter(Boolean) };
  const text = (key: 'allowIps' | 'blockIps' | 'defaultMessage' | 'exemptRoles' | 'logDays' | 'alertAfter', label: string, help: string, multiline = false, type = 'text') => (
    <TextField label={label} type={type} value={draft[key]} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} error={Boolean(errors[key])} helperText={errors[key] ?? help} multiline={multiline} minRows={multiline ? 2 : undefined} disabled={disabled} size="small" fullWidth />
  );
  return (
    <SectionForm section="rate-limits" title="Rate limiting" draft={body} schema={rateLimitSettingsSchema} disabled={disabled} onSaved={onSaved} setErrors={setErrors}>
      <FormControlLabel control={<Switch checked={draft.enabled} disabled={disabled} onChange={(_, v) => setDraft((d) => ({ ...d, enabled: v }))} />} label="Rate limiting on" />
      <FormControlLabel control={<Switch checked={draft.monitorOnly} disabled={disabled} onChange={(_, v) => setDraft((d) => ({ ...d, monitorOnly: v }))} />} label="Monitor only: count, but block nobody" />
      {text('exemptRoles', 'Exempt roles', 'Roles no rule ever limits, separated by commas.')}
      {text('allowIps', 'Always allowed', 'IP addresses or ranges, one per line.', true)}
      {text('blockIps', 'Always blocked', 'IP addresses or ranges, one per line.', true)}
      {text('defaultMessage', 'Message', 'What a blocked caller is told when the rule has no message of its own.')}
      <FormControlLabel control={<Switch checked={draft.headers} disabled={disabled} onChange={(_, v) => setDraft((d) => ({ ...d, headers: v }))} />} label="Tell callers how much is left (RateLimit headers)" />
      <FormControlLabel control={<Switch checked={draft.logBlocks} disabled={disabled} onChange={(_, v) => setDraft((d) => ({ ...d, logBlocks: v }))} />} label="Write down who is blocked" />
      {text('logDays', 'Days a finished block is kept', 'From 1 to 365.', false, 'number')}
      {text('alertAfter', 'Refusals in an hour before the team hears', 'Only for rules that notify the team. The alert is an event that the alert rules in Logs can send on.', false, 'number')}
    </SectionForm>
  );
}

function StatusPageForm({ initial, disabled, onSaved }: Readonly<{ initial: StatusPageSettings; disabled: boolean; onSaved: () => void }>) {
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const text = (key: 'title' | 'intro', label: string, help: string, minRows?: number) => (
    <TextField label={label} value={draft[key]} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} error={Boolean(errors[key])} helperText={errors[key] ?? help} multiline={Boolean(minRows)} minRows={minRows} disabled={disabled} fullWidth />
  );
  return (
    <SectionForm section="status-page" title="Status page" draft={draft} schema={statusPageSettingsSchema} disabled={disabled} onSaved={onSaved} setErrors={setErrors}>
      {text('title', 'Title', 'The heading of the page your customers open.')}
      {text('intro', 'Introduction', 'A line or two under the title. Leave it empty for none.', 2)}
      <FormControlLabel control={<Switch checked={draft.acceptReports} disabled={disabled} onChange={(_, v) => setDraft((d) => ({ ...d, acceptReports: v }))} />} label="Visitors can report a problem" />
    </SectionForm>
  );
}

type Unit = 'm' | 'h' | 'd';
const UNITS: Array<[Unit, string]> = [['m', 'Minutes'], ['h', 'Hours'], ['d', 'Days']];

/** "7d" as 7 days; anything unreadable as the default, a week. */
export function parseExpiry(raw: string | null): { value: number; unit: Unit } {
  const m = /^(\d+)\s*([mhd])$/i.exec((raw ?? '').trim());
  return m ? { value: Number(m[1]), unit: m[2]!.toLowerCase() as Unit } : { value: 7, unit: 'd' };
}

function AuthForm({ initial, disabled, onSaved }: Readonly<{ initial: AuthSettings; disabled: boolean; onSaved: () => void }>) {
  const [draft, setDraft] = useState(() => ({ jwtNoExpiry: initial.jwtNoExpiry, ...parseExpiry(initial.jwtExpiresIn) }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <SectionForm section="authentication" title="Sign-in tokens" draft={draft} schema={authSettingsSchema} disabled={disabled} onSaved={onSaved} setErrors={setErrors}>
      <FormControlLabel
        control={<Switch checked={draft.jwtNoExpiry} color="warning" disabled={disabled} onChange={(_, v) => setDraft((d) => ({ ...d, jwtNoExpiry: v }))} />}
        label={<Box><Typography variant="body2" sx={{ fontWeight: 600 }}>Tokens never expire</Typography><Typography variant="caption" color="text.secondary">Not recommended for production.</Typography></Box>}
      />
      <Stack direction="row" spacing={1}>
        <TextField
          label="Duration"
          type="number"
          value={draft.value}
          onChange={(e) => setDraft((d) => ({ ...d, value: Number(e.target.value) }))}
          error={Boolean(errors.value)}
          helperText={errors.value}
          disabled={disabled || draft.jwtNoExpiry}
          size="small"
          sx={{ maxWidth: 160 }}
        />
        <TextField select label="Unit" value={draft.unit} onChange={(e) => setDraft((d) => ({ ...d, unit: e.target.value as Unit }))} disabled={disabled || draft.jwtNoExpiry} size="small" sx={{ minWidth: 160 }}>
          {UNITS.map(([u, label]) => <MenuItem key={u} value={u}>{label}</MenuItem>)}
        </TextField>
      </Stack>
      <Typography variant="caption" color="text.secondary">How long a sign-in lasts before the person signs in again.</Typography>
    </SectionForm>
  );
}

function DeletionForm({ initial, disabled, onSaved }: Readonly<{ initial: DeletionSettings; disabled: boolean; onSaved: () => void }>) {
  const [days, setDays] = useState(String(initial.retentionDays));
  const [places, setPlaces] = useState(initial.places.join('\n'));
  const [autoComplete, setAutoComplete] = useState(initial.autoComplete);
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <SectionForm section="deletions" title="Account deletions" draft={{ retentionDays: days, places, autoComplete }} schema={deletionSettingsSchema} disabled={disabled} onSaved={onSaved} setErrors={setErrors}>
      <TextField
        label="Days before an account is deleted"
        type="number"
        value={days}
        onChange={(e) => setDays(e.target.value)}
        error={Boolean(errors.retentionDays)}
        helperText={errors.retentionDays ?? 'From 1 to 365. Requests already waiting keep their date.'}
        disabled={disabled}
        size="small"
        slotProps={{ htmlInput: { min: 1, max: 365 } }}
      />
      <TextField
        label="Where customers are kept"
        value={places}
        onChange={(e) => setPlaces(e.target.value)}
        error={Boolean(errors.places)}
        helperText={errors.places ?? 'One per line, such as the shop, the newsletter or the CRM. Each is ticked once the person is gone from it.'}
        disabled={disabled}
        multiline
        minRows={3}
      />
      <FormControlLabel control={<Switch checked={autoComplete} disabled={disabled} onChange={(_, v) => setAutoComplete(v)} />} label="Close a request by itself when its day has come and every place is ticked" />
    </SectionForm>
  );
}

const SIGN_IN_FIELDS: Array<[keyof SignInSettings, string, string]> = [
  ['keepDays', 'Days a sign-in is kept', 'From 7 to 730. Older ones are deleted every day.'],
  ['logDays', 'Days the access log is kept', 'From 30 to 1825: who opened the sign-in log, and when.'],
  ['exceptionHours', 'Hours an exception counts', 'From 1 to 720, from the moment it is approved.'],
];

function SignInForm({ initial, disabled, onSaved }: Readonly<{ initial: SignInSettings; disabled: boolean; onSaved: () => void }>) {
  const [draft, setDraft] = useState<Record<keyof SignInSettings, string>>({ keepDays: String(initial.keepDays), logDays: String(initial.logDays), exceptionHours: String(initial.exceptionHours) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <SectionForm section="sign-ins" title="Sign-ins" draft={draft} schema={signInSettingsSchema} disabled={disabled} onSaved={onSaved} setErrors={setErrors}>
      {SIGN_IN_FIELDS.map(([key, label, help]) => (
        <TextField key={key} label={label} type="number" value={draft[key]} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} error={Boolean(errors[key])} helperText={errors[key] ?? help} disabled={disabled} />
      ))}
    </SectionForm>
  );
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function BackupForm({ initial, disabled, onSaved }: Readonly<{ initial: BackupSettings; disabled: boolean; onSaved: () => void }>) {
  const [draft, setDraft] = useState<Omit<BackupSettings, 'keepLast'> & { keepLast: string }>({ ...initial, keepLast: String(initial.keepLast) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const text = (key: 'timeOfDay' | 'utcOffset' | 'keepLast', label: string, help: string) => (
    <TextField label={label} value={draft[key]} onChange={(e) => setDraft((d) => ({ ...d, [key]: e.target.value }))} error={Boolean(errors[key])} helperText={errors[key] ?? help} disabled={disabled} size="small" />
  );
  return (
    <SectionForm section="backups" title="Backup schedule" draft={draft} schema={backupSettingsSchema} disabled={disabled} onSaved={onSaved} setErrors={setErrors}>
      <FormControlLabel control={<Switch checked={draft.enabled} disabled={disabled} onChange={(_, v) => setDraft((d) => ({ ...d, enabled: v }))} />} label="Scheduled backups on" />
      <Stack direction="row" spacing={1}>
        <TextField select label="How often" value={draft.frequency} onChange={(e) => setDraft((d) => ({ ...d, frequency: e.target.value as BackupSettings['frequency'] }))} disabled={disabled} size="small" sx={{ minWidth: 140 }}>
          <MenuItem value="daily">Daily</MenuItem>
          <MenuItem value="weekly">Weekly</MenuItem>
        </TextField>
        {draft.frequency === 'weekly' && (
          <TextField select label="Day" value={draft.weekday} onChange={(e) => setDraft((d) => ({ ...d, weekday: Number(e.target.value) }))} disabled={disabled} size="small" sx={{ minWidth: 140 }}>
            {WEEKDAYS.map((w, i) => <MenuItem key={w} value={i}>{w}</MenuItem>)}
          </TextField>
        )}
      </Stack>
      {text('timeOfDay', 'Time', '24-hour time, such as 03:00.')}
      {text('utcOffset', 'UTC offset', 'The organization’s offset, such as +05:30: 03:00 there is the time used.')}
      {text('keepLast', 'Keep', 'How many scheduled backups to keep, from 1 to 90.')}
    </SectionForm>
  );
}

/** The signed-in person's own token for reading any table of this portal as JSON. */
export function TableApi() {
  const { org, definition } = usePortal();
  const info = useApi<TokenInfo>(tokenPath(org.slug));
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState('');
  if (info.loading && !info.data) return <Loading />;
  if (info.error && !info.data) return <Problem error={info.error} retry={info.reload} />;
  const t = info.data!;
  const run = async (action: () => Promise<TokenInfo>) => {
    setError('');
    try {
      const r = await action();
      setFresh(r.token ?? null);
    } catch (e) {
      setError(message(e));
    }
    info.reload();
  };
  const sample = `${tableUrl(org.slug, definition.modules[0]?.id ?? 'issues')}?token=${fresh ?? '<your token>'}&page=1&pageSize=25`;
  return (
    <Card title="Table API">
      <Stack spacing={1.5}>
        <Typography variant="body2" color="text.secondary">
          A personal token for reading this portal&apos;s tables as JSON. It acts as you, so it reads only what you can already see; rotating or revoking it retires every URL built from it at once.
        </Typography>
        <Alert severity="warning">Anyone with the token can read what you can. Keep it out of shared documents and public code.</Alert>
        {fresh && <Alert severity="success">Copy your token now: it is shown only this once.</Alert>}
        <Typography data-testid="table-api-token" variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all', p: 1.5, borderRadius: 1, bgcolor: 'action.hover' }}>
          {fresh ?? (t.hasToken ? 'A token is active. It was shown once, when it was made.' : 'No token yet.')}
        </Typography>
        {t.createdAt && (
          <Typography variant="caption" color="text.secondary">
            Issued {formatDateTime(t.createdAt)} · {t.lastUsedAt ? `last used ${formatDateTime(t.lastUsedAt)}` : 'never used'}
          </Typography>
        )}
        <Typography variant="caption" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{sample}</Typography>
        {error && <Alert severity="error">{error}</Alert>}
        <Stack direction="row" spacing={1}>
          <Button variant="contained" color="inherit" onClick={() => void run(() => rotateToken(org.slug))}>{t.hasToken ? 'Rotate token' : 'Generate token'}</Button>
          {fresh && <Button color="inherit" onClick={() => void navigator.clipboard?.writeText(fresh)}>Copy</Button>}
          <Button color="error" disabled={!t.hasToken} onClick={() => void run(() => revokeToken(org.slug))}>Revoke</Button>
        </Stack>
      </Stack>
    </Card>
  );
}
