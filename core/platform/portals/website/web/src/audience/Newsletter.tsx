/** Newsletter subscribers: how many there are, who they are, adding one by hand, and turning one off or on again. */
import { check, FormDialog, ModuleDataTable, SectionHeader, Stat, StatusChip, useApi, usePortal, z, type DataColumn } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useCallback, useRef, useState } from 'react';
import { createRecord, listPath, txt, updateRecord, type Page, type Rec } from '../api.ts';
import { day, Field, useAct, useSite } from '../common.tsx';

const subscriberSchema = z.object({
  email: z.string().trim().toLowerCase().regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email'),
  name: z.string().trim().max(120, 'Use 120 characters or fewer'),
});

export function Newsletter({ title }: Readonly<{ title: string }>) {
  const { org } = useSite();
  const act = useAct();
  const { definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'subscribers')!;
  const subscribed = useApi<Page<Rec>>(listPath(org, 'subscribers', { status: 'subscribed' }));
  const left = useApi<Page<Rec>>(listPath(org, 'subscribers', { status: 'unsubscribed' }));
  const refetch = useRef<(() => void) | null>(null);
  const [adding, setAdding] = useState(false);

  const reload = () => { refetch.current!(); subscribed.reload(); left.reload(); };
  const change = async (s: Rec, on: boolean) => {
    const email = txt(s, 'email');
    const ok = await act(() => updateRecord(org, 'subscribers', s, { status: on ? 'subscribed' : 'unsubscribed' }), {
      done: on ? `${email} is subscribed` : `${email} is unsubscribed`,
      ask: on
        ? { title: `Subscribe ${email} again?`, message: 'Only do this when they asked for it.', confirmLabel: 'Subscribe' }
        : { title: `Unsubscribe ${email}?`, message: 'They get no more newsletters.', confirmLabel: 'Unsubscribe' },
    });
    if (ok) reload();
  };
  const latest = useRef(change);
  latest.current = change;
  const columns = useCallback((all: DataColumn<Rec>[]): DataColumn<Rec>[] => [
    ...all.filter((c) => c.field !== 'updatedAt' && c.field !== 'unsubscribedAt').map((c) => (c.field === 'status' ? {
      ...c,
      render: (s: Rec) => (txt(s, 'status') === 'subscribed'
        ? <StatusChip label="Subscribed" tone="good" />
        : <StatusChip label={`Unsubscribed ${day(txt(s, 'unsubscribedAt'))}`.trim()} />),
    } : c)),
    { field: 'createdAt', header: 'Since', type: 'datetime', filterable: false, render: (s) => day(s.createdAt) },
    {
      field: 'change', header: 'Change', type: 'actions', align: 'right',
      render: (s) => {
        const on = txt(s, 'status') === 'subscribed';
        const label = on ? 'Unsubscribe' : 'Subscribe again';
        return <Button size="small" color="inherit" onClick={() => void latest.current(s, !on)} aria-label={`${label} ${txt(s, 'email')}`}>{label}</Button>;
      },
    },
  ], []);

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="People who asked for the newsletter on the website." actions={<Button variant="contained" onClick={() => setAdding(true)}>Add subscriber</Button>} />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, 1fr)' }, gap: 1.5 }}>
        <Stat label="Subscribed" value={subscribed.data?.total ?? '…'} />
        <Stat label="Unsubscribed" value={left.data?.total ?? '…'} />
      </Box>
      <ModuleDataTable module={module} tableId="website-subscribers" columns={columns} refetchRef={refetch} emptyText="No subscriber here yet, or none matches." searchPlaceholder="Search by email or name" exportName="subscribers" />
      {adding && <AddDialog onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </Stack>
  );
}

function AddDialog({ onClose, onSaved }: Readonly<{ onClose: () => void; onSaved: () => void }>) {
  const { org } = useSite();
  const [form, setForm] = useState({ email: '', name: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog title="Add subscriber" description="Add someone who asked you for the newsletter in person or by message." submitLabel="Add" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(subscriberSchema, form);
        setErrors(checked.errors);
        if (!checked.ok) return { fields: checked.errors };
        await createRecord(org, 'subscribers', { email: checked.value.email, name: checked.value.name || null, signupSource: 'admin', status: 'subscribed' });
        onSaved();
      }}>
      <Field label="Email" type="email" value={form.email} onChange={(email) => setForm((f) => ({ ...f, email }))} error={errors.email} required />
      <Field label="Name" value={form.name} onChange={(name) => setForm((f) => ({ ...f, name }))} error={errors.name} />
    </FormDialog>
  );
}
