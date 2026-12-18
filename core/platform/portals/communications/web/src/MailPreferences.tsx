/**
 * Mail preferences: who switched which kind of email (or WhatsApp message) off, from where and why; one person's
 * preferences today; and a change recorded by hand for someone who asked by phone or reply.
 */
import { Card, check, FormDialog, formatDateTime, LogView, ScrollBox, SectionHeader, Stat, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { personPath, preferenceSummaryPath, recordChange, type PersonPreferences, type PreferenceInput, type PreferenceSummary } from './api.ts';
import { BucketBars, categoryLabel, count, DaysPicker, Empty, Loading, Problem } from './common.tsx';
import { EMAIL, OPTIONAL, preferenceSchema, REQUIRED } from './schemas.ts';

const REASONS: Record<string, string> = {
  'too-many': 'Too many emails', 'not-relevant': 'Not relevant', 'never-asked': 'Never asked for them', privacy: 'Privacy', other: 'Other',
};
const ORIGINS: Record<string, string> = { app: 'App', website: 'Website', portal: 'Portal', email: 'Email link', whatsapp: 'WhatsApp', import: 'Import', unrecorded: 'Not recorded' };

function ChangeDialog({ org, channel, initialEmail, onClose, onSaved }: Readonly<{ org: string; channel: 'email' | 'whatsapp'; initialEmail: string; onClose: () => void; onSaved: () => void }>) {
  const [draft, setDraft] = useState<PreferenceInput>({ email: initialEmail, phone: '', name: '', category: 'marketing', channel, subscribed: false, origin: 'portal', reason: '', ref: '', note: '', confirm: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: Exclude<keyof PreferenceInput, 'subscribed' | 'confirm'>) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const submit = async () => {
    const c = check(preferenceSchema, draft);
    setErrors(c.errors);
    if (!c.ok) return;
    await recordChange(org, { ...draft, email: c.value.email, phone: c.value.phone, note: c.value.note, reason: draft.subscribed ? '' : draft.reason });
    onSaved();
  };
  return (
    <FormDialog
      title="Record a preference change"
      description="For someone who asked by phone, reply or in person. Sends obey the latest change for each person and category."
      onSubmit={submit}
      onFieldErrors={setErrors}
      onClose={onClose}
    >
      <TextField label="Email" type="email" value={draft.email} onChange={set('email')} required error={!!errors.email} helperText={errors.email} />
      {channel === 'whatsapp' && <TextField label="WhatsApp number" type="tel" value={draft.phone} onChange={set('phone')} required error={!!errors.phone} helperText={errors.phone ?? 'WhatsApp messages to this number obey the change.'} />}
      <TextField label="Name" value={draft.name} onChange={set('name')} />
      <TextField select label="Category" value={draft.category} onChange={set('category')} error={!!errors.category} helperText={errors.category}>
        {[...OPTIONAL, ...REQUIRED].map((c) => <MenuItem key={c} value={c}>{categoryLabel(c)}{(REQUIRED as readonly string[]).includes(c) ? ' (always sent)' : ''}</MenuItem>)}
      </TextField>
      <FormControlLabel
        control={<Switch checked={draft.subscribed} onChange={(e) => setDraft((d) => ({ ...d, subscribed: e.target.checked }))} />}
        label={draft.subscribed ? 'Receives this kind of email' : 'Switched off'}
      />
      {!draft.subscribed && (
        <TextField select label="Reason" value={draft.reason} onChange={set('reason')}>
          <MenuItem value="">Not given</MenuItem>
          {Object.entries(REASONS).map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
        </TextField>
      )}
      <TextField label="Note" value={draft.note} onChange={set('note')} multiline minRows={2} error={!!errors.note} helperText={errors.note} />
      <FormControlLabel control={<Checkbox checked={draft.confirm} onChange={(e) => setDraft((d) => ({ ...d, confirm: e.target.checked }))} />} label="Send the person a message that says what changed" />
    </FormDialog>
  );
}

function Person({ org, email, channel }: Readonly<{ org: string; email: string; channel: string }>) {
  const { data, error, reload } = useApi<PersonPreferences>(personPath(org, email, channel));
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  return (
    <Stack spacing={1}>
      <ScrollBox label={`Preferences of ${data.email}`}>
        <Table size="small" aria-label={`Preferences of ${data.email}`}>
          <TableHead>
            <TableRow>
              <TableCell>Category</TableCell>
              <TableCell>Today</TableCell>
              <TableCell>Changed</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {data.categories.map((c) => (
              <TableRow key={c.category}>
                <TableCell>{categoryLabel(c.category)}{c.optional ? '' : ' (always sent)'}</TableCell>
                <TableCell><StatusChip label={c.subscribed ? 'Receives' : 'Switched off'} tone={c.subscribed ? 'good' : 'warn'} /></TableCell>
                <TableCell>{c.changedAt ? formatDateTime(c.changedAt) : '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollBox>
      <Typography variant="caption" color="text.secondary">
        {data.history.length ? `${data.history.length} change${data.history.length === 1 ? '' : 's'} on record.` : 'No change on record: this person receives everything.'}
      </Typography>
    </Stack>
  );
}

export function MailPreferences({ title }: Readonly<{ title: string }>) {
  const { org, definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'preference-changes')!;
  const [days, setDays] = useState(30);
  const [channel, setChannel] = useState<'email' | 'whatsapp'>('email');
  const [lookup, setLookup] = useState('');
  const [person, setPerson] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const summary = useApi<PreferenceSummary>(preferenceSummaryPath(org.slug, days, channel));
  const s = summary.data;
  const find = (e: FormEvent) => {
    e.preventDefault();
    const email = lookup.trim().toLowerCase();
    if (!EMAIL.test(email)) {
      setLookupError('Enter one valid email address');
      return;
    }
    setLookupError(null);
    setPerson(email);
  };

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description={module.description}
        actions={(
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            <ToggleButtonGroup size="small" exclusive value={channel} onChange={(_, v: 'email' | 'whatsapp' | null) => v && setChannel(v)} aria-label="Channel">
              <ToggleButton value="email">Email</ToggleButton>
              <ToggleButton value="whatsapp">WhatsApp</ToggleButton>
            </ToggleButtonGroup>
            <DaysPicker value={days} options={[30, 90, 365]} onChange={setDays} />
            <Button variant="contained" onClick={() => setRecording(true)}>Record a change</Button>
          </Stack>
        )}
      />
      {summary.error && <Problem error={summary.error} retry={summary.reload} />}
      {summary.loading && !s && <Loading />}
      {s && (
        <>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }}>
            <Stat label="People opted out now" value={count(s.people_opted_out)} hint="Of at least one category" />
            <Stat label="Opted out of everything" value={count(s.people_opted_out_all)} hint="Every category that can be switched off" />
            <Stat label="Opt-outs" value={count(s.opt_outs)} hint={`In the last ${s.range_days} days`} />
            <Stat label="Opt-ins" value={count(s.opt_ins)} hint={`In the last ${s.range_days} days`} />
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' }, gap: 1.5 }}>
            <Card title="By category">
              <ScrollBox label="By category">
                <Table size="small" aria-label="By category">
                  <TableHead>
                    <TableRow>
                      <TableCell>Category</TableCell>
                      <TableCell align="right">Opted out now</TableCell>
                      <TableCell align="right">Opt-outs</TableCell>
                      <TableCell align="right">Opt-ins</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {s.by_category.map((r) => (
                      <TableRow key={r.category}>
                        <TableCell>{categoryLabel(r.category)}</TableCell>
                        <TableCell align="right">{count(r.opted_out_now)}</TableCell>
                        <TableCell align="right">{count(r.opt_outs)}</TableCell>
                        <TableCell align="right">{count(r.opt_ins)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollBox>
            </Card>
            <Card title="Where changes came from">
              {s.by_source.length ? <BucketBars items={s.by_source} label="Where changes came from" name={(k) => ORIGINS[k] ?? k} /> : <Empty>No change in this period.</Empty>}
            </Card>
          </Box>
        </>
      )}
      <Card title="One person">
        <Stack component="form" direction="row" onSubmit={find} sx={{ gap: 1, alignItems: 'flex-start', mb: 1 }} noValidate>
          <TextField size="small" label="Email" value={lookup} onChange={(e) => setLookup(e.target.value)} error={!!lookupError} helperText={lookupError} sx={{ minWidth: 260 }} />
          <Button type="submit" variant="outlined">Look up</Button>
        </Stack>
        {person ? <Person key={`${person}/${channel}/${reloadKey}`} org={org.slug} email={person} channel={channel} /> : <Empty>Look someone up to see what they receive today.</Empty>}
      </Card>
      <LogView
        module={module}
        pinned={{ channel }}
        filters={['category', 'origin', 'reason']}
        columns={['email', 'category', 'subscribed', 'origin', 'reason', 'trigger']}
        reloadKey={reloadKey}
        empty="No preference change yet."
      />
      {recording && (
        <ChangeDialog
          org={org.slug}
          channel={channel}
          initialEmail={person ?? ''}
          onClose={() => setRecording(false)}
          onSaved={() => { setRecording(false); setReloadKey((k) => k + 1); summary.reload(); }}
        />
      )}
    </Stack>
  );
}
