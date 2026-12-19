/** The Loyalty section: what the shop owes its customers in points, store credit and gift cards, who holds the most points, every entry, and points given or taken by hand. */
import { Card, dates, Empty, formatMoney, FormDialog, FormRecordInput, FormText, ModuleDataTable, notifySuccess, PartsChart, request, rules, SectionHeader, sectionPath, SpecChart, StatTile, useApi, usePortal, useSchemaForm, y } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { num, text, type Loyalty, type Programs } from './api.ts';
import { Loaded, RecordLink, useShop } from './common.tsx';

const WHOLE = 'Enter a whole number, with a minus to take points.';
export const pointsSchema = y.object({ customer: y.string().required('Choose a customer.'), points: y.string().trim().required(WHOLE).matches(/^-?\d{1,9}$/, WHOLE), note: rules.text(500).required('Say why the points change.') });

function Adjust({ onSaved, onClose }: Readonly<{ onSaved: () => void; onClose: () => void }>) {
  const { api } = useShop();
  const customer = usePortal().definition.modules.find((m) => m.id === 'loyalty-entries')!.fields.find((f) => f.key === 'customer')!;
  const form = useSchemaForm(pointsSchema, {
    defaultValues: { customer: '', points: '', note: '' },
    onSubmit: async ({ points, ...values }) => {
      await request(`${api}/loyalty`, { method: 'POST', body: { ...values, points: Number(points) } });
      notifySuccess('The points were changed.');
      onSaved();
      onClose();
    },
  });
  return (
    <FormDialog title="Give or take points" submitLabel="Save the points" form={form} onClose={onClose}>
      <FormRecordInput field={{ ...customer, required: true }} />
      <FormText name="points" label="Points" size="small" hint="With a minus to take points, such as -50." required />
      <FormText name="note" label="Why" size="small" hint="Kept in the customer’s points history." required multiline minRows={2} />
    </FormDialog>
  );
}

const half = { display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 1.5, alignItems: 'start' };
const SEVERITY = { warning: 'warning', info: 'info', good: 'success' } as const;

/** What customers can still spend, how points come and go, and what to look at. */
function Owed({ programs, points }: Readonly<{ programs: Programs; points: number }>) {
  const { months, credit, creditHolders, giftCards, giftCardCount, owed, insights } = programs;
  return (
    <>
      <Box sx={half}>
        <Card title="What customers can still spend">
          <Stack spacing={1.5}>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1 }}>
              <StatTile label="Together" value={formatMoney(owed)} />
              <StatTile label="Store credit" value={formatMoney(credit)} hint={`${creditHolders} ${creditHolders === 1 ? 'customer' : 'customers'}`} />
              <StatTile label="Gift cards" value={formatMoney(giftCards)} hint={`${giftCardCount} not used yet`} />
            </Box>
            <PartsChart title="Where it is" parts={[{ label: 'Points', value: points }, { label: 'Store credit', value: credit }, { label: 'Gift cards', value: giftCards }]} format={(v) => formatMoney(v)} />
          </Stack>
        </Card>
        <Card>
          <SpecChart spec={{
            id: 'points', title: 'Points by month', description: 'Earned and used in the last 12 months', type: 'bar', axis: 'category', format: 'number', labels: months.map((m) => dates.formatMonth(m.month)),
            series: [{ key: 'earned', label: 'Earned', data: months.map((m) => m.earned) }, { key: 'used', label: 'Used', data: months.map((m) => m.used) }],
          }} />
        </Card>
      </Box>
      {insights.length > 0 && (
        <Card title="Worth a look">
          <Stack spacing={1}>{insights.map((i) => <Alert key={i.text} severity={SEVERITY[i.tone]}>{i.text}</Alert>)}</Stack>
        </Card>
      )}
    </>
  );
}

export function LoyaltyPage({ title }: Readonly<{ title: string }>) {
  const { org, api, manager } = useShop();
  const module = usePortal().definition.modules.find((m) => m.id === 'loyalty-entries')!;
  const state = useApi<Loyalty>(`${api}/loyalty`);
  const refetch = useRef<(() => void) | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description={module.description} actions={manager && <Button variant="contained" color="inherit" onClick={() => setAdjusting(true)}>Give or take points</Button>} />
      <Loaded state={state}>
        {(data) => (
          <>
            {!data.on && <Alert severity="info">Customers earn no points now. An owner or admin can turn them on in <Link component={RouterLink} to={sectionPath(org, 'settings')}>Shop settings</Link>.</Alert>}
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 1 }}>
              <StatTile label="Customers with points" value={data.members} />
              <StatTile label="Points they hold" value={data.outstanding} hint={`Worth ${formatMoney(data.worth)}`} />
              <StatTile label="Earned" value={data.earned} />
              <StatTile label="Used" value={data.used} hint={`${data.givenBack} given back`} />
              <StatTile label="Taken back" value={data.takenBack} hint="For refunds and cancelled orders" />
              <StatTile label="Changed by hand" value={data.adjusted} />
            </Box>
            <Owed programs={data.programs} points={data.worth} />
            <Card title="Most points">
              {data.top.length === 0 && <Empty>Nobody has points yet.</Empty>}
              {data.top.map((c) => (
                <Stack key={c.id} direction="row" sx={{ justifyContent: 'space-between', py: 0.5 }}>
                  <RecordLink section="customers" id={c.id}>{text(c, 'name')}</RecordLink>
                  <Typography variant="body2">{num(c, 'points')}</Typography>
                </Stack>
              ))}
            </Card>
          </>
        )}
      </Loaded>
      <ModuleDataTable module={module} tableId="ecomm-loyalty" refetchRef={refetch} searchPlaceholder="Search customer or order" emptyText="No points yet." />
      {adjusting && <Adjust onSaved={() => { state.reload(); refetch.current?.(); }} onClose={() => setAdjusting(false)} />}
    </Stack>
  );
}
