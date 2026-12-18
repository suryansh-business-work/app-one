/**
 * The first page: the portal's figures and charts and the state of the connections, as cards each person can arrange
 * (the layout is kept on the server) and save as a picture.
 */
import { DashboardGrid, formatValue, orgApi, SectionHeader, sectionPath, SpecChart, Stat, useApi, usePortal, type DashboardWidget, type Summary } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { healthPath, localToday, type HealthPage } from './api.ts';
import { State } from './common.tsx';
import { BacklogStats } from './Health.tsx';

function Figures({ kpis }: Readonly<{ kpis: Summary['kpis'] }>) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' }, gap: 1.5 }}>
      {kpis.map((k) => <Stat key={k.id} label={k.label} value={formatValue(k.value, k.format, k.currency)} hint={k.hint} />)}
    </Box>
  );
}

function Channels({ health }: Readonly<{ health: HealthPage }>) {
  return (
    <Stack spacing={1}>
      {[...health.channels, ...health.webhooks].map((c) => (
        <Stack key={c.id} direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
          <Typography variant="body2" noWrap>{c.name}</Typography>
          <State value={c.state} />
        </Stack>
      ))}
    </Stack>
  );
}

function widgetsOf(summary: Summary, health: HealthPage | null, open: (section: string, label: string) => DashboardWidget['actions']): DashboardWidget[] {
  return [
    { id: 'figures', title: 'Now', w: 12, h: 5, render: () => <Figures kpis={summary.kpis} /> },
    ...(health
      ? [
        { id: 'deliveries', title: 'Webhook deliveries', w: 7, h: 4, actions: open('webhook-deliveries', 'All deliveries'), render: () => <BacklogStats backlog={health.backlog} /> },
        { id: 'connections', title: 'Connections', w: 5, h: 4, actions: open('health', 'Health'), render: () => <Channels health={health} /> },
      ]
      : []),
    ...summary.charts.map((chart) => ({ id: chart.id, title: chart.title, w: 6, h: 6, render: () => <SpecChart spec={chart} /> })),
  ];
}

export function Overview() {
  const { org, definition } = usePortal();
  const path = useMemo(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return `${orgApi(org.slug)}/summary?${new URLSearchParams({ tz: zone, today: localToday() }).toString()}`;
  }, [org.slug]);
  const summary = useApi<Summary>(path);
  const health = useApi<HealthPage>(healthPath(org.slug));
  const error = summary.error ?? health.error;
  const reload = () => {
    summary.reload();
    health.reload();
  };
  const open = (section: string, label: string) => <Button size="small" color="inherit" component={Link} to={sectionPath(org.slug, section)}>{label}</Button>;
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={definition.name} description={definition.description} actions={<Button color="inherit" onClick={reload} disabled={summary.loading}>Refresh</Button>} />
      {error && <Alert severity="error" action={<Button color="inherit" onClick={reload}>Retry</Button>}>{error.message}</Alert>}
      {summary.loading && <LinearProgress aria-label="Loading" />}
      {summary.data && <DashboardGrid dashboardId="developers-overview" exportName={definition.name} widgets={widgetsOf(summary.data, health.data, open)} />}
    </Stack>
  );
}
