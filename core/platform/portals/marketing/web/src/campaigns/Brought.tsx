/** What a campaign brought: orders, payments and leads of people who clicked it, and what that is worth. */
import { Card, DataTable, formatMoney, formatValue, StatTile, useApi, usePortal, type DataColumn } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { Loading, plural, Problem } from '../common.tsx';
import { conversionsPath, type Conversions } from './api.ts';
import { SOURCES } from './CampaignSettings.tsx';

const ONE: Record<string, string> = { orders: 'Order', payments: 'Payment', leads: 'Converted lead' };
const COLUMNS: DataColumn<Conversions['items'][number]>[] = [
  { field: 'label', header: 'What', hideable: false, render: (c) => `${ONE[c.source]}: ${c.label}` },
  { field: 'name', header: 'Who' },
  { field: 'at', header: 'When', type: 'datetime' },
  { field: 'amount', header: 'Worth', type: 'number', align: 'right', render: (c) => formatMoney(c.amount) },
];

export function Brought({ campaign }: Readonly<{ campaign: string }>) {
  const { org } = usePortal();
  const brought = useApi<Conversions>(conversionsPath(org.slug, campaign));
  const c = brought.data;
  if (!c) return brought.error ? <Problem error={brought.error} retry={brought.reload} /> : <Loading />;
  return (
    <Stack spacing={2}>
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' } }}>
        <StatTile label="Results" value={c.total} />
        <StatTile label="Revenue" value={formatMoney(c.revenue)} />
        {c.perPerson !== null && <StatTile label="For each person reached" value={formatMoney(c.perPerson)} />}
        {c.perBudget !== null && <StatTile label="For each 1 spent" value={formatValue(c.perBudget, 'number')} />}
      </Box>
      <Card title="Results">
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          {c.sources.length > 0
            ? `${c.sources.map((s) => SOURCES[s]).join(', ')} within ${plural(c.days, 'day', 'days')} after somebody clicked the email or read the WhatsApp message. The last campaign they answered gets the result.`
            : 'Nothing counts as a result. Choose what does in the campaign settings.'}
        </Typography>
        <DataTable tableId="campaign-results" ariaLabel="Results of the campaign" columns={COLUMNS} rows={c.items} getRowId={(i) => i.id} emptyText="No result yet." />
      </Card>
    </Stack>
  );
}
