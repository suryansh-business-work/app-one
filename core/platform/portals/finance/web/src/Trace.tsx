/** Find a payment: any id, reference, email or bank number, across payments, invoices, refunds and money paid out. */
import { Card, formatDate, formatMoney, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { financeApi, str } from './api.ts';
import { queryPath, type TraceAnswer } from './billing.ts';
import { Loading, Problem, Status } from './common.tsx';
import { Field } from './Field.tsx';
import { Row } from './Invoices.tsx';
import { PaymentBody } from './PaymentDetail.tsx';

export function Trace({ title }: Readonly<{ title: string }>) {
  const { org, definition } = usePortal();
  const [words, setWords] = useState('');
  const [asked, setAsked] = useState('');
  const found = useApi<TraceAnswer>(asked ? queryPath(`${financeApi(org.slug)}/trace`, { q: asked }) : null);
  const a = found.data;
  const short = words.trim().length < 3;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Type what you have: a payment or order ID, an invoice number, a bank reference or a customer's email." />
      <Stack component="form" direction="row" spacing={1} sx={{ maxWidth: 640 }} onSubmit={(e) => { e.preventDefault(); setAsked(words.trim()); }}>
        <Field label="ID, reference or email" value={words} onChange={setWords} help="3 characters or more." />
        <Button type="submit" variant="contained" color="inherit" disabled={short} sx={{ alignSelf: 'flex-start' }}>Find</Button>
      </Stack>
      {found.error ? <Problem error={found.error} retry={found.reload} /> : found.loading ? <Loading /> : a && (
        <>
          {a.payments.length + a.others.length === 0 && <Alert severity="info">Nothing has “{asked}”. Check it against the bank statement or the customer's message.</Alert>}
          {a.more > 0 && <Alert severity="info">{a.more} more payments match. Type more of the reference to see them.</Alert>}
          {a.payments.map((p) => <Card key={p.record.id} title={str(p.record.values.reference)} action={<Status value={p.record.values.status} />}><PaymentBody detail={p} /></Card>)}
          {a.others.length > 0 && (
            <Card title="Also found">
              {a.others.map((o) => (
                <Row key={`${o.module}:${o.id}`} title={`${definition.modules.find((m) => m.id === o.module)!.singular}: ${o.title ?? '—'}`} note={[o.reference, formatDate(o.day), formatMoney(o.amount)].filter(Boolean).join(' · ')}>
                  <Status value={o.status} />
                </Row>
              ))}
            </Card>
          )}
        </>
      )}
      {!asked && <Typography variant="body2" color="text.secondary">The answer shows the whole story of a payment: its invoices, refunds and emails.</Typography>}
    </Stack>
  );
}
