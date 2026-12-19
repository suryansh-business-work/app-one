/** My own time: every person sees exactly what is recorded about them, who looked at it, and decides about consent. */
import {
  Card, Empty, errorMessage, FormAutocomplete, FormDialog, FormSelect, FormText, KeyValues, notifyError, notifySuccess, rules, ScrollBox, t, tn, UrlTabs, useConfirm, usePortal, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { noticeSeen, removeDevice, setPresence, setTimeZone, type Device, type Notice, type Tracked } from './api.ts';
import { Frame, hours, isTracked, moment, PRESENCE, presenceText, StateOf, useFresh, weekText } from './common.tsx';
import { MyConsent } from './Consent.tsx';
import { MonthHours } from './MonthHours.tsx';
import { NoAccess } from './NoAccess.tsx';

type Part = Readonly<{ me: Tracked; reload: () => void }>;

function Notices({ notices, onSeen }: Readonly<{ notices: Notice[]; onSeen: () => void }>) {
  const { org } = usePortal();
  const seen = async (id: string) => {
    try {
      await noticeSeen(org.slug, id);
      onSeen();
    } catch (e) {
      notifyError(errorMessage(e));
    }
  };
  return notices.map((n) => (
    <Alert key={n.id} severity="info" action={<Button color="inherit" size="small" aria-label={t('Got it: {{title}}', { title: n.title })} onClick={() => void seen(n.id)}>{t('Got it')}</Button>}>
      <AlertTitle>{n.title}</AlertTitle>
      <Typography variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{n.text}</Typography>
      <Typography variant="caption">{n.from} · {moment(n.at)}</Typography>
    </Alert>
  ));
}

const STATUS = y.object({ state: y.string().oneOf(Object.keys(PRESENCE)).required(), note: rules.text(140) });

function StatusDialog({ me, onClose, onDone }: Readonly<{ me: Tracked; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(STATUS, {
    defaultValues: { state: me.presence.state, note: me.presence.note },
    onSubmit: async ({ state, note }) => { await setPresence(org.slug, state, note); onDone(); },
  });
  return (
    <FormDialog title={t('My status')} description={t('The people who manage your time see it on their live page.')} form={form} onClose={onClose}>
      <FormSelect name="state" label={t('Status')} options={Object.entries(PRESENCE).map(([value, label]) => ({ value, label: t(label) }))} />
      <FormText name="note" label={t('Note')} hint={t('Optional, such as “Back at 14:00”.')} />
    </FormDialog>
  );
}

const ZONE = y.object({ timeZone: rules.text(100) });

function ZoneDialog({ me, onClose, onDone }: Readonly<{ me: Tracked; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(ZONE, {
    defaultValues: { timeZone: me.access.ownTimeZone },
    onSubmit: async ({ timeZone }) => { await setTimeZone(org.slug, timeZone); onDone(); },
  });
  return (
    <FormDialog title={t('My time zone')} description={t('It decides when your day begins and ends.')} form={form} onClose={onClose}>
      <FormAutocomplete name="timeZone" label={t('Time zone')} options={Intl.supportedValuesOf('timeZone').map((value) => ({ value, label: value.replaceAll('_', ' ') }))} hint={t('Leave it empty to follow your computer.')} />
    </FormDialog>
  );
}

function TodayCard({ me, reload }: Part) {
  const [dialog, setDialog] = useState<'status' | 'zone' | null>(null);
  const { today, access, presence } = me;
  const worked = today.activeMs + today.offComputerMs;
  const part = today.targetMs > 0 ? Math.min(100, Math.round(worked / today.targetMs * 100)) : 100;
  const done = () => { setDialog(null); reload(); };
  return (
    <Card
      title={t('Today')}
      action={access.active && <Button color="inherit" variant="outlined" onClick={() => setDialog('status')}>{t('Change my status')}</Button>}
    >
      <Stack spacing={1.5}>
        <Typography variant="h3" component="p">{today.targetMs > 0 ? t('{{worked}} of {{target}}', { worked: hours(worked), target: hours(today.targetMs) }) : hours(worked)}</Typography>
        <LinearProgress variant="determinate" value={part} color="success" aria-label={t('Share of the expected time')} sx={{ height: 8, borderRadius: 1 }} />
        {today.dayOff && <Typography variant="body2">{t('Today is free: {{why}}.', { why: today.dayOff.name || t('day off') })}</Typography>}
        <KeyValues columns={3} items={[
          [t('Status'), [presenceText(presence.state), presence.note].filter(Boolean).join(' · ')],
          [t('Expected'), access.targetMinutes === null && !access.days ? t('As everybody in the organization') : t('{{days}}, {{time}} a day', { days: access.days ? weekText(access.days) : t('The usual days'), time: access.targetMinutes === null ? t('the usual time') : hours(access.targetMinutes * 60_000) })],
          [t('Time zone'), <Box key="zone" component="span">{access.timeZone}{access.active && <Button color="inherit" size="small" sx={{ ml: 1 }} onClick={() => setDialog('zone')}>{t('Change time zone')}</Button>}</Box>],
        ]} />
      </Stack>
      {dialog === 'status' && <StatusDialog me={me} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === 'zone' && <ZoneDialog me={me} onClose={() => setDialog(null)} onDone={done} />}
    </Card>
  );
}

/** Who looked at my screenshots and places: the server writes every look down. */
function Looks({ me }: Readonly<{ me: Tracked }>) {
  if (me.looks.length === 0) return <Empty>{t('Nobody looked at your screenshots or places.')}</Empty>;
  return (
    <ScrollBox label={t('Who looked')}>
      <Table size="small" aria-label={t('Who looked')}>
        <TableHead><TableRow><TableCell>{t('Who')}</TableCell><TableCell>{t('What')}</TableCell><TableCell>{t('Last time')}</TableCell></TableRow></TableHead>
        <TableBody>
          {me.looks.map((l) => (
            <TableRow key={`${l.by}|${l.what}|${l.of}|${l.at}`}>
              <TableCell sx={{ overflowWrap: 'anywhere' }}>{l.name || l.by}</TableCell>
              <TableCell>{l.what === 'places' ? t('Your places of a day') : t('The screenshot of {{when}}', { when: moment(l.of) })}{l.times > 1 ? ` · ${tn(l.times, '{{count}} time', '{{count}} times')}` : ''}</TableCell>
              <TableCell>{moment(l.at)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollBox>
  );
}

function Privacy({ me, reload }: Part) {
  return (
    <Stack spacing={2}>
      {me.consent.acceptedAt && <Card><MyConsent me={me} onAnswer={reload} /></Card>}
      <Card title={t('Who looked')}><Looks me={me} /></Card>
      {me.consents.length > 0 && (
        <Card title={t('My answers')}>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
            {me.consents.map((c) => (
              <Typography key={`${c.version}|${c.acceptedAt}`} component="li" variant="body2">
                {t('Accepted on {{when}}', { when: moment(c.acceptedAt) })}{c.name && ` · ${c.name}`}{c.withdrawnAt ? ` · ${t('withdrawn on {{when}}', { when: moment(c.withdrawnAt) })}` : ''}
              </Typography>
            ))}
          </Box>
        </Card>
      )}
    </Stack>
  );
}

function Computers({ me, reload }: Part) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const remove = async (d: Device) => {
    if (!await confirm({ title: t('Sign “{{name}}” out?', { name: d.name }), message: t('The app on it stops at once. Time it did not send yet is lost.'), confirmLabel: t('Sign out'), destructive: true })) return;
    try {
      await removeDevice(org.slug, d.id);
      notifySuccess(t('The computer was signed out.'));
      reload();
    } catch (e) {
      notifyError(errorMessage(e));
    }
  };
  if (me.devices.length === 0) return <Card><Empty>{t('No computer is connected. Get the app under “Get the app” and sign in there.')}</Empty></Card>;
  return (
    <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { md: '1fr 1fr' } }}>
      {me.devices.map((d) => (
        <Card key={d.id} title={d.name} action={<Button color="error" aria-label={t('Sign out {{name}}', { name: d.name })} onClick={() => void remove(d)}>{t('Sign out')}</Button>}>
          <KeyValues items={[
            [t('State'), <StateOf key="state" online={d.online} state={d.state} />], [t('Last heard of'), moment(d.lastSeenAt)],
            [t('System'), [d.osName || d.platform, d.osVersion].filter(Boolean).join(' ')], [t('App version'), d.appVersion],
            [t('Connected since'), moment(d.createdAt)], [t('Still to send'), d.waiting > 0 ? tn(d.waiting, '{{count}} item', '{{count}} items') : t('Nothing')],
          ]} />
        </Card>
      ))}
    </Box>
  );
}

function Mine({ me, reload }: Part) {
  useFresh(['notice', 'tracker'], reload);
  return (
    <Stack spacing={2}>
      <Notices notices={me.notices} onSeen={reload} />
      {!me.access.active && <Alert severity="info">{t('Your tracking access ended on {{when}}. What was recorded stays here for you to see.', { when: moment(me.access.endedAt) })}</Alert>}
      {me.access.active && !me.consent.acceptedAt && <Card title={t('Before you start')}><MyConsent me={me} onAnswer={reload} /></Card>}
      <UrlTabs label={t('My time')} items={[
        { value: 'hours', label: t('Hours'), content: <Stack spacing={2}><TodayCard me={me} reload={reload} /><MonthHours person={me.email} own /></Stack> },
        { value: 'privacy', label: t('Privacy'), content: <Privacy me={me} reload={reload} /> },
        { value: 'computers', label: t('Computers'), count: me.devices.length || null, content: <Computers me={me} reload={reload} /> },
      ]} />
    </Stack>
  );
}

export function MyTime({ title }: Readonly<{ title: string }>) {
  return (
    <Frame title={title} description={t('Everything that is recorded about you. The people who manage your time see the same, and nobody sees more.')}>
      {(me, reload) => (isTracked(me) ? <Mine me={me} reload={reload} /> : <NoAccess me={me} />)}
    </Frame>
  );
}
