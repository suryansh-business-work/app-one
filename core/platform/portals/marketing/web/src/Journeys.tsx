/** What people did after they clicked a short link: how far they got, and the latest clicks one by one. */
import { Card, DataTable, formatDateTime, formatMoney, FunnelChart, orgCurrency, useApi, usePortal, type DataColumn } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { journeysPath, type JourneyClick, type JourneyStep, type LinkJourneys } from './api.ts';
import { Loading, Problem } from './common.tsx';

const STEPS: Record<string, string> = { visit: 'Opened the website', lead: 'Left their address', signup: 'Signed up', order: 'Ordered' };

export function Journeys({ link, days }: Readonly<{ link: string; days: number }>) {
  const { org } = usePortal();
  const journeys = useApi<LinkJourneys>(journeysPath(org.slug, link, days));
  const j = journeys.data;
  if (!j) return journeys.error ? <Problem error={journeys.error} retry={journeys.reload} /> : <Loading />;
  const money = (n: number) => formatMoney(n, orgCurrency());
  const step = (s: JourneyStep) => [STEPS[s.kind], s.value === null ? '' : money(s.value), s.page, formatDateTime(s.at)].filter(Boolean).join(' · ');
  const columns: DataColumn<JourneyClick>[] = [
    { field: 'at', header: 'Clicked', type: 'datetime', hideable: false },
    { field: 'platform', header: 'Came from' },
    { field: 'device', header: 'Device' },
    { field: 'browser', header: 'Browser', hidden: true },
    { field: 'country', header: 'Country' },
    { field: 'city', header: 'City', hidden: true },
    {
      field: 'steps', header: 'What they did after it', sortable: false, filterable: false, exportable: false,
      render: (c) => {
        if (c.steps.length === 0) return c.private ? 'Asked not to be followed' : 'Nothing known';
        return <Stack component="ol" sx={{ m: 0, pl: 2 }}>{c.steps.map((s, i) => <li key={`${s.at}-${String(i)}`}>{step(s)}</li>)}</Stack>;
      },
    },
  ];
  return (
    <Card title="After the click">
      <Stack spacing={2}>
        <Typography variant="body2" color="text.secondary">
          Counted on websites that carry the script from Website campaigns, for 30 days after a click.
          {j.value > 0 && ` Orders so far: ${money(j.value)}.`}
        </Typography>
        <FunnelChart title="How far people got" stages={[{ key: 'click', label: 'Clicked', count: j.clicks }, ...j.funnel.map((f) => ({ key: f.kind, label: STEPS[f.kind]!, count: f.clicks }))]} />
        <DataTable tableId="link-journeys" ariaLabel="Clicks one by one" columns={columns} rows={j.rows} getRowId={(c) => c.id} />
      </Stack>
    </Card>
  );
}
