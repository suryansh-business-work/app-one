/** One booking: who, when, tickets, money, the conversation and what happened, with everything the team can do about it. */
import {
  Card, DetailHero, DetailPage, DownloadButton, Empty, Form, FormSubmit, FormText, KeyValues, ScrollBox, StatTile, rules, useApi, useChoices, useConfirm, useSchemaForm, y,
} from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import type { Booking } from '../api.ts';
import { act, Choice, free, Line, Lines, money, people, send, span, useDesk, when, longDay } from '../common.tsx';
import { CancelBooking, EditBooking, MoneyDialog, MoveBooking, type DialogProps } from './BookingDialogs.tsx';

type Values = {
  number: string; name: string; what: string; kind: string; status: string; payment: string; startsAt: string; endsAt: string; timeZone: string; guests: number; price: number; discount: number; coupon?: string;
  paid: number; refunded: number; refundDue: number; email: string; phone?: string; note?: string; teamNote?: string; channel?: string; cancelReason?: string; cancelNote?: string; event?: string;
};
export const valuesOf = (b: Booking) => b.record.values as unknown as Values;

const DIALOGS = {
  move: MoveBooking, cancel: CancelBooking, edit: EditBooking,
  pay: (p: DialogProps) => <MoneyDialog {...p} back={false} />, refund: (p: DialogProps) => <MoneyDialog {...p} back />,
};

function Guests({ b, take }: Readonly<{ b: Booking; take: (step: string, body: object, done: string) => void }>) {
  const { status } = valuesOf(b);
  const sure = status === 'confirmed' || status === 'completed' || status === 'no-show';
  return (
    <Card title="People and tickets">
      <ScrollBox label="People and tickets">
        <Table aria-label="People and tickets">
          <TableHead><TableRow><TableCell>Name</TableCell><TableCell>Ticket</TableCell><TableCell>Came</TableCell></TableRow></TableHead>
          <TableBody>
            {b.guests.map((g, i) => {
              const name = g.name || `Person ${i + 1}`;
              return (
                <TableRow key={g.code}>
                  <TableCell sx={{ overflowWrap: 'anywhere' }}>{name}</TableCell>
                  <TableCell sx={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{g.code}</TableCell>
                  <TableCell>
                    <Switch checked={!!g.came} disabled={!sure} slotProps={{ input: { 'aria-label': `${name} came` } }} onChange={(e) => take('came', { guest: i, came: e.target.checked }, 'Saved.')} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </ScrollBox>
    </Card>
  );
}

function Talk({ b, onDone }: Readonly<{ b: Booking; onDone: (b: Booking) => void }>) {
  const { api } = useDesk();
  const { timeZone } = valuesOf(b);
  const form = useSchemaForm(y.object({ text: rules.text(2000).required('Write something first.') }), {
    defaultValues: { text: '' },
    onSubmit: async (body) => {
      onDone(await send<Booking>('POST', api(`bookings/${b.record.id}/say`), body));
      form.reset();
    },
  });
  return (
    <Card title="Messages">
      <Stack spacing={2}>
        {b.talk.length === 0 && <Empty>Nothing was written yet. The visitor gets what you write by email and can answer from their link.</Empty>}
        <Stack component="ol" aria-label="Messages" spacing={1.5} sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {b.talk.map((m) => (
            <Box component="li" key={m.at + m.text} sx={{ alignSelf: m.from === 'team' ? 'flex-end' : 'flex-start', maxWidth: '85%', p: 1.5, borderRadius: 1, bgcolor: 'action.hover' }}>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{m.text}</Typography>
              <Typography variant="caption" color="text.secondary">{m.name}, {when(m.at, timeZone)}</Typography>
            </Box>
          ))}
        </Stack>
        <Form form={form} label="Write to the visitor">
          <FormText name="text" label="Message" multiline minRows={2} required />
          <div><FormSubmit busyLabel="Sending…">Send</FormSubmit></div>
        </Form>
      </Stack>
    </Card>
  );
}

function Details({ b }: Readonly<{ b: Booking }>) {
  const v = valuesOf(b);
  const reason = useChoices('bookings', 'cancelReason');
  const { open } = useDesk();
  return (
    <Stack spacing={2}>
      <Card title="Details">
        <KeyValues items={[
          ['What', v.event ? <Link component="button" onClick={() => open('events', `/${v.event}`)}>{v.what}</Link> : v.what], ['When', `${longDay(v.startsAt, v.timeZone)}, ${span(v.startsAt, v.endsAt, v.timeZone)} (${v.timeZone})`],
          ['Place', b.place], ['With', b.crew.join(', ')], ['Email', <Link key="mail" href={`mailto:${v.email}`}>{v.email}</Link>], ['Phone', v.phone && <Link href={`tel:${v.phone}`}>{v.phone}</Link>],
          ['Note', v.note], ['Note of the team', v.teamNote], ...b.answers.map((a): [string, ReactNode] => [a.question, a.answer]),
          ...(v.status === 'cancelled' ? [['Why it was cancelled', [v.cancelReason && reason.label(v.cancelReason), v.cancelNote].filter(Boolean).join('. ')] as [string, ReactNode]] : []),
        ]} />
      </Card>
      <Card title="Cancellation rules">
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{b.policy.name}</Typography>
        {b.policy.lines.map((l) => <Typography key={l} variant="body2">{l}</Typography>)}
        <Typography variant="caption" color="text.secondary">{b.accepted ? `Accepted ${when(b.accepted, v.timeZone)}` : 'Booked by the team'}</Typography>
      </Card>
    </Stack>
  );
}

function Money({ b, show }: Readonly<{ b: Booking; show: (what: keyof typeof DIALOGS) => void }>) {
  const v = valuesOf(b);
  const { boss } = useDesk();
  const method = useChoices('payments', 'method');
  return (
    <Stack spacing={2}>
      <Card title="Price">
        <KeyValues columns={3} items={[
          ['Price', free(v.price)], ['Discount', v.discount > 0 && `${money(v.discount)} with ${v.coupon}`], ['Price rule', b.rule], ['Paid', money(v.paid)], ['Given back', money(v.refunded)], ['To give back', money(v.refundDue)],
        ]} />
      </Card>
      <Lines
        title="Payments" empty="No money was written down yet."
        action={<>{v.status !== 'cancelled' && b.kept < v.price && <Button color="inherit" variant="outlined" onClick={() => show('pay')}>Payment received</Button>}{boss && b.kept > 0 && <Button color="inherit" variant="outlined" onClick={() => show('refund')}>Give money back</Button>}</>}
      >
        {b.payments.map((p) => (
          <Line key={p.id} main={`${p.kind === 'refund' ? '−' : '+'} ${money(p.amount)}`} detail={[method.label(p.method), p.reference, p.note, when(p.at, v.timeZone)].filter(Boolean).join(' · ')} />
        ))}
      </Lines>
    </Stack>
  );
}

function Actions({ b, show, take }: Readonly<{ b: Booking; show: (what: keyof typeof DIALOGS) => void; take: (step: string, body: object, done: string) => void }>) {
  const { api } = useDesk();
  const confirm = useConfirm();
  const { status, startsAt, number } = valuesOf(b);
  const live = status === 'pending' || status === 'confirmed';
  const begun = Date.parse(startsAt) <= Date.now();
  const sure = async () => {
    if (b.waitPay && !b.waitTeam && !await confirm({ title: 'Confirm without the money?', message: `${money(b.owed)} was not paid yet.`, confirmLabel: 'Confirm' })) return;
    take('confirm', {}, 'The booking is confirmed.');
  };
  const button = (label: string, onClick: () => void) => <Button key={label} color="inherit" variant="outlined" onClick={onClick}>{label}</Button>;
  return (
    <>
      {status === 'pending' && <Button variant="contained" color="inherit" onClick={() => void sure()}>Confirm</Button>}
      {live && !begun && button('Move', () => show('move'))}
      {begun && status !== 'completed' && status !== 'cancelled' && button('They came', () => take('finish', { came: true }, 'Marked as done.'))}
      {begun && status !== 'no-show' && status !== 'cancelled' && button('Did not come', () => take('finish', { came: false }, 'Marked as not come.'))}
      {button('Change', () => show('edit'))}
      {live && button('Send again', () => take('resend', {}, 'They get it again with a new link.'))}
      {(status === 'confirmed' || status === 'completed') && <DownloadButton variant="outlined" path={api(`bookings/${b.record.id}/tickets`)} fileName={`${number}.pdf`}>Tickets</DownloadButton>}
      {live && <Button color="error" variant="outlined" onClick={() => show('cancel')}>Cancel</Button>}
    </>
  );
}

export function BookingView({ id }: Readonly<{ id: string }>) {
  const { api, home } = useDesk();
  const state = useApi<Booking>(api(`bookings/${id}`));
  // What a step answered is newer than what was read when the page opened.
  const [after, setAfter] = useState<Booking | null>(null);
  const [open, setOpen] = useState<keyof typeof DIALOGS | null>(null);
  const b = after ?? state.data;
  const take = (step: string, body: object, done: string) => void act(async () => setAfter(await send<Booking>('POST', api(`bookings/${id}/${step}`), body)), done);
  if (!b) return <DetailPage backTo={home} backLabel="Bookings" hero={null} loading={!state.error} error={state.error} onRetry={state.reload} />;
  const v = valuesOf(b);
  const Dialog = open && DIALOGS[open];
  return (
    <>
      <DetailPage
        backTo={home} backLabel="Bookings" tabsLabel="Parts of the booking"
        hero={(
          <DetailHero
            title={v.name} subtitle={`${v.number} · ${v.what}`} chips={<><Choice value={v.status} /><Choice field="payment" value={v.payment} /></>}
            actions={<Actions b={b} show={setOpen} take={take} />}
            stats={(
              <>
                <StatTile label="When" value={when(v.startsAt, v.timeZone)} hint={v.timeZone} />
                <StatTile label="People" value={people(v.guests)} hint={`${b.guests.filter((g) => g.came).length} came`} />
                <StatTile label="Price" value={free(v.price)} hint={b.owed > 0 ? `${money(b.owed)} to pay before` : undefined} />
                {v.refundDue > 0 && <StatTile label="To give back" value={money(v.refundDue)} />}
              </>
            )}
          />
        )}
        tabs={[
          { value: 'details', label: 'Details', content: <Details b={b} /> }, { value: 'people', label: 'People and tickets', content: <Guests b={b} take={take} /> },
          { value: 'messages', label: 'Messages', content: <Talk b={b} onDone={setAfter} /> }, { value: 'money', label: 'Money', content: <Money b={b} show={setOpen} /> },
          { value: 'history', label: 'History', content: <Lines title="What happened" empty="Nothing yet.">{b.log.map((l) => <Line key={l.at + l.what} main={l.what} detail={`${l.by}, ${when(l.at, v.timeZone)}`} />)}</Lines> },
        ]}
      />
      {Dialog && <Dialog b={b} onClose={() => setOpen(null)} onDone={setAfter} />}
    </>
  );
}
