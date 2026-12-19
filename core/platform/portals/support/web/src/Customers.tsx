/**
 * Customer history: everything one person asked Support, found by their email or phone number. A ticket's page shows
 * the same in short (`CustomerCard`).
 */
import { Card, formatDateTime, KeyValues, ScrollBox, SectionHeader, sectionPath, useApi, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import { useState, type FormEvent } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { customerPath, type CustomerHistory, type HistoryItem } from './api.ts';
import { Chip, Empty, Loading, Problem } from './common.tsx';

/** What each record is called, and the page that opens it. */
const KINDS: Record<HistoryItem['module'], { label: string; section: string; param: string }> = {
  tickets: { label: 'Ticket', section: 'tickets', param: 'ticket' },
  callbacks: { label: 'Callback', section: 'callbacks', param: 'callback' },
  chats: { label: 'Chat', section: 'live-chat', param: 'chat' },
  problems: { label: 'Reported problem', section: 'problems', param: 'problem' },
  'faq-submissions': { label: 'Question', section: 'faq-submissions', param: 'question' },
};

const when = (at: string | null) => (at ? formatDateTime(at) : '—');

const itemPath = (org: string, item: HistoryItem) =>
  `${sectionPath(org, KINDS[item.module].section)}?${new URLSearchParams({ [KINDS[item.module].param]: item.id }).toString()}`;

export const historyPath = (org: string, email: string, phone: string) =>
  `${sectionPath(org, 'customers')}?${new URLSearchParams({ email, phone }).toString()}`;

export function Customers({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [params, setParams] = useSearchParams();
  const asked = { email: params.get('email') ?? '', phone: params.get('phone') ?? '' };
  const [email, setEmail] = useState(asked.email);
  const [phone, setPhone] = useState(asked.phone);
  const found = useApi<CustomerHistory>(asked.email || asked.phone ? customerPath(org.slug, asked.email, asked.phone) : null);
  const search = (e: FormEvent) => {
    e.preventDefault();
    setParams({ email: email.trim(), phone: phone.trim() });
  };
  const h = found.data;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Everything one customer asked, by their email or phone number." />
      <Stack component="form" onSubmit={search} direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ maxWidth: 720 }}>
        <TextField label="Email" value={email} onChange={(e) => setEmail(e.target.value)} size="small" fullWidth />
        <TextField label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} size="small" fullWidth />
        <Button type="submit" variant="contained" color="inherit" sx={{ flexShrink: 0 }}>Show history</Button>
      </Stack>
      {found.error ? <Problem error={found.error} retry={found.reload} /> : found.loading ? <Loading /> : !h ? (
        <Card><Empty>Enter an email or a phone number.</Empty></Card>
      ) : h.items.length === 0 ? <Card><Empty>Nobody with these details has asked anything yet.</Empty></Card> : (
        <>
          <Card title={h.name ?? 'Customer'}><Summary history={h} /></Card>
          <Card title="History">
            <ScrollBox label="History">
              <Table size="small" aria-label="History">
                <TableHead>
                  <TableRow>
                    <TableCell>When</TableCell>
                    <TableCell>What</TableCell>
                    <TableCell>About</TableCell>
                    <TableCell>Status</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {h.items.map((item) => (
                    <TableRow key={`${item.module}-${item.id}`}>
                      <TableCell>{formatDateTime(item.at)}</TableCell>
                      <TableCell>{KINDS[item.module].label}{item.no ? ` ${item.no}` : ''}</TableCell>
                      <TableCell><Link component={RouterLink} to={itemPath(org.slug, item)}>{item.title || 'Open'}</Link></TableCell>
                      <TableCell><Chip value={item.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollBox>
          </Card>
        </>
      )}
    </Stack>
  );
}

function Summary({ history: h }: Readonly<{ history: CustomerHistory }>) {
  return (
    <KeyValues
      items={[
        ['Email', h.email ?? '—'],
        ['Phone', h.phone ?? '—'],
        ['Open tickets', String(h.openTickets)],
        ['Average rating', h.rating === null ? '—' : `${h.rating}/5`],
        ['First contact', when(h.firstSeen)],
        ['Last contact', when(h.lastSeen)],
      ]}
    />
  );
}

/** The customer of a ticket: what else they asked lately. Nothing without an email or a phone number. */
export function CustomerCard({ email, phone, ticket }: Readonly<{ email: string; phone: string; ticket: string }>) {
  const { org } = usePortal();
  const found = useApi<CustomerHistory>(email || phone ? customerPath(org.slug, email, phone) : null);
  if (!email && !phone) return null;
  const others = (found.data?.items ?? []).filter((i) => i.id !== ticket);
  return (
    <Card title="Customer" action={<Button size="small" component={RouterLink} to={historyPath(org.slug, email, phone)}>Full history</Button>}>
      {found.error ? <Problem error={found.error} retry={found.reload} /> : !found.data ? <Loading /> : (
        <Stack spacing={1}>
          <KeyValues
            columns={1}
            items={[
              ['Open tickets', String(found.data.openTickets)],
              ['Average rating', found.data.rating === null ? '—' : `${found.data.rating}/5`],
              ['First contact', when(found.data.firstSeen)],
            ]}
          />
          {others.length === 0 ? <Empty>Their first request.</Empty> : others.slice(0, 5).map((i) => (
            <Link key={`${i.module}-${i.id}`} component={RouterLink} to={itemPath(org.slug, i)} variant="body2">
              {KINDS[i.module].label}{i.no ? ` ${i.no}` : ''} · {i.title || 'Open'}
            </Link>
          ))}
        </Stack>
      )}
    </Card>
  );
}
