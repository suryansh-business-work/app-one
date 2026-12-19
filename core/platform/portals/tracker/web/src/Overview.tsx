/** The first page: what an owner still has to set up, my own day, and how the team does this month. */
import { Card, formatDate, PartsChart, SectionHeader, sectionPath, Stat, t, TrendChart, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { Link as To } from 'react-router-dom';
import { api, type Claim, type Device, type Live, type Me, type Report, type Tracked } from './api.ts';
import { hours, inHours, isTracked, Loaded, presenceText, rangeOf, useFresh } from './common.tsx';
import { NoAccess } from './NoAccess.tsx';
import { SetupSteps } from './Setup.tsx';

const MOST = 8;

function Mine({ me }: Readonly<{ me: Tracked }>) {
  const { org } = usePortal();
  const { today } = me;
  const worked = today.activeMs + today.offComputerMs;
  return (
    <Card title={t('My day')} action={<Button component={To} to={sectionPath(org.slug, 'my-time')} color="inherit" variant="outlined">{t('Open my time')}</Button>}>
      <Typography variant="h3" component="p">{today.targetMs > 0 ? t('{{worked}} of {{target}}', { worked: hours(worked), target: hours(today.targetMs) }) : hours(worked)}</Typography>
      <LinearProgress variant="determinate" value={today.targetMs > 0 ? Math.min(100, Math.round(worked / today.targetMs * 100)) : 100} color="success" aria-label={t('Share of the expected time')} sx={{ height: 8, borderRadius: 1, my: 1.5 }} />
      <Typography variant="body2">{[formatDate(today.day), presenceText(me.presence.state), today.dayOff?.name].filter(Boolean).join(' · ')}</Typography>
      {!me.consent.acceptedAt && me.access.active && <Typography variant="body2" sx={{ mt: 1 }}>{t('Nothing is recorded yet: you have to accept the consent text under “My time” first.')}</Typography>}
    </Card>
  );
}

const Tiles = ({ children }: Readonly<{ children: ReactNode }>) => <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>{children}</Box>;

function Team() {
  const { org } = usePortal();
  const live = useApi<Live>(api(org.slug, 'team/live'));
  const claims = useApi<{ claims: Claim[] }>(api(org.slug, 'team/claims', { status: 'pending' }));
  const devices = useApi<{ devices: Device[] }>(api(org.slug, 'devices'));
  const month = useApi<Report>(api(org.slug, 'reports/hours', rangeOf('month')));
  useFresh(['tracker'], live.reload);
  const to = (section: string, text: string) => <Link component={To} to={sectionPath(org.slug, section)} variant="body2" sx={{ display: 'inline-block', py: 0.5 }}>{text}</Link>;
  return (
    <Stack spacing={2}>
      <Loaded state={live}>{({ people }) => (
        <Tiles>
          <Stat label={t('Recording now')} value={people.filter((p) => p.state === 'recording').length} hint={t('of {{count}} people', { count: people.length })} />
          <Stat label={t('Claims to decide')} value={claims.data?.claims.length ?? '—'} />
          <Stat label={t('Computers online')} value={devices.data ? devices.data.devices.filter((d) => d.online).length : '—'} hint={devices.data ? t('of {{count}}', { count: devices.data.devices.length }) : undefined} />
          <Stat label={t('Worked this month')} value={month.data ? hours(month.data.total.workedMs) : '—'} hint={month.data ? t('{{time}} expected until now', { time: hours(month.data.total.targetMs) }) : undefined} />
        </Tiles>
      )}</Loaded>
      <Stack direction="row" useFlexGap sx={{ columnGap: 2, flexWrap: 'wrap' }}>{to('live', t('See who works now'))}{to('approvals', t('Decide on claims'))}{to('reports', t('Open the reports'))}</Stack>
      <Loaded state={month}>{(report) => {
        const people = report.people.filter((p) => p.total.workedMs > 0).sort((a, b) => b.total.workedMs - a.total.workedMs).slice(0, MOST);
        const systems = devices.data?.devices.map((d) => d.osName || d.platform) ?? [];
        return (
          <>
            <Card>
              <TrendChart
                title={t('Hours of the team this month')} type="bar" labels={report.days.map((d) => d.day)}
                series={[{ key: 'worked', label: t('Worked'), data: report.days.map((d) => inHours(d.workedMs)) }, { key: 'target', label: t('Expected'), data: report.days.map((d) => inHours(d.targetMs)) }]}
              />
            </Card>
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { md: 'repeat(2, minmax(0, 1fr))' } }}>
              <Card><PartsChart title={t('Most hours this month')} parts={people.map((p) => ({ label: p.name, value: inHours(p.total.workedMs) }))} format={(h) => hours(h * 3_600_000)} /></Card>
              <Card><PartsChart title={t('Computers by system')} parts={[...new Set(systems)].map((label) => ({ label, value: systems.filter((s) => s === label).length }))} /></Card>
            </Box>
          </>
        );
      }}</Loaded>
    </Stack>
  );
}

export function Overview({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const me = useApi<Me>(api(org.slug, 'me'));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={t('Work time from the desktop app. Everybody sees exactly what is recorded about them.')} />
      <Loaded state={me}>{(data) => (
        <>
          {data.manages && <SetupSteps />}
          {isTracked(data) && <Mine me={data} />}
          {data.leads && <Team />}
          {!isTracked(data) && !data.leads && <NoAccess me={data} />}
        </>
      )}</Loaded>
    </Stack>
  );
}
