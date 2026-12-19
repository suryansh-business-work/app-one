/** The section for carts left behind: shoppers who gave their email and did not order, with the reminder each got. */
import { formatDateTime, formatMoney, request, SectionHeader, type DataColumn } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useMemo, useRef, useState } from 'react';
import type { LeftCart, LeftCarts } from '../api.ts';
import { act, RecordLink, useShop } from '../common.tsx';
import { CART_LABELS } from '../labels.ts';
import { Answers, Chip, Off, plain, Tiles } from './Answers.tsx';

const inIt = (c: LeftCart) => c.lines.map((l) => `${l.quantity} x ${l.title}`).join(', ');

export function CartsPage({ title }: Readonly<{ title: string }>) {
  const { api } = useShop();
  const [answer, setAnswer] = useState<LeftCarts | null>(null);
  const reload = useRef<(() => void) | null>(null);
  const columns = useMemo<Array<DataColumn<LeftCart>>>(() => plain([
    { field: 'email', header: 'Shopper', hideable: false, render: (c) => (c.customer ? <RecordLink section="customers" id={c.customer}>{c.name || c.email}</RecordLink> : c.email) },
    { field: 'lines', header: 'In the cart', minWidth: 220, value: inIt },
    { field: 'value', header: 'Worth', align: 'right', render: (c) => formatMoney(c.value) },
    { field: 'status', header: 'Status', render: (c) => <Chip labels={CART_LABELS} value={c.status} /> },
    { field: 'touchedAt', header: 'Last changed', render: (c) => formatDateTime(c.touchedAt) },
    { field: 'remindedAt', header: 'Reminded', render: (c) => c.remindedAt && `${formatDateTime(c.remindedAt)}${c.reminders > 1 ? ` (${c.reminders} times)` : ''}` },
    {
      field: 'remind', header: 'Reminder', type: 'actions',
      render: (c) => ['open', 'reminded'].includes(c.status) && (
        <Button size="small" aria-label={`Send a reminder to ${c.email}`}
          onClick={() => void act(() => request(`${api}/carts/${c.id}/remind`, { method: 'POST', body: {} }), 'The reminder is on its way.').then((sent) => sent && reload.current?.())}>Send</Button>
      ),
    },
  ]), [api]);
  const hours = answer?.hours ?? 0;
  const most = answer?.most ?? 1;
  const first = `after ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="Carts of shoppers who gave their email and did not order. Each reminder has a link to say no more." />
      {answer && !answer.on && <Off>The shop keeps no carts now.</Off>}
      {answer && (
        <Tiles items={[
          { label: 'Waiting', value: answer.open, hint: hours === 0 ? 'Reminders go out only by hand' : most > 1 ? `Up to ${most} emails go out, the first ${first}` : `One email goes out ${first}` },
          { label: 'Worth', value: formatMoney(answer.openValue) },
          { label: 'Ordered after a reminder', value: answer.recovered },
          { label: 'Came back', value: formatMoney(answer.recoveredValue) },
        ]} />
      )}
      <Answers<LeftCart, LeftCarts> path="carts" label="Carts" columns={columns} tabs={CART_LABELS} onAnswer={setAnswer} reload={reload} search="Search name, email or order" empty="No carts here." />
    </Stack>
  );
}
