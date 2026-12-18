/** The Loyalty section: what customers hold in points, who holds the most, every entry, and points given or taken by hand. */
import { Card, Empty, FieldInput, formatMoney, FormDialog, ModuleDataTable, notifySuccess, request, SectionHeader, sectionPath, StatTile, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { num, text, type Loyalty } from './api.ts';
import { Field, Loaded, RecordLink, useShop, type Errors } from './common.tsx';

function Adjust({ onSaved, onClose }: Readonly<{ onSaved: () => void; onClose: () => void }>) {
  const { api } = useShop();
  const customer = usePortal().definition.modules.find((m) => m.id === 'loyalty-entries')!.fields.find((f) => f.key === 'customer')!;
  const [who, setWho] = useState('');
  const [points, setPoints] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const submit = async () => {
    if (!/^-?\d{1,9}$/.test(points.trim())) return setErrors({ points: 'Enter a whole number, with a minus to take points.' });
    setErrors({});
    await request(`${api}/loyalty`, { method: 'POST', body: { customer: who, points: Number(points), note } });
    notifySuccess('The points were changed.');
    onSaved();
    return onClose();
  };
  return (
    <FormDialog title="Give or take points" submitLabel="Save the points" onSubmit={submit} onFieldErrors={setErrors} onClose={onClose}>
      <FieldInput field={{ ...customer, required: true }} value={who} onChange={(id) => setWho(String(id))} error={errors.customer} />
      <Field label="Points" value={points} onChange={setPoints} error={errors.points} help="With a minus to take points, such as -50." required />
      <Field label="Why" value={note} onChange={setNote} error={errors.note} help="Kept in the customer’s points history." required multiline />
    </FormDialog>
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
