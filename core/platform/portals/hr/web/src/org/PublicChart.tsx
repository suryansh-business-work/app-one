/** The page behind a shared link (`/s/<token>`, no sign-in): one team's chart to read, with pay and scorecards only when the link has them. */
import { ApiError, Card, ColorModeProvider, formatMoney, KeyValues, Loading, Stat, StatusChip, TreeEditor, useApi, type TreeNode } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { parseJson } from '../api.ts';
import { SEAT_KIND, SEAT_STATUS, label } from '../labels.ts';
import { PayFacts, ScorecardFacts } from './SeatFacts.tsx';
import type { Kra, SeatPay } from './seat.ts';

type Seat = {
  id: string; parent: string | null; title: string; kind: string; status: string; person: string | null; incomingName: string | null; department: string | null;
  employment: string | null; responsibilities: string | null; sortOrder: number | null; payLines?: string | null; monthlyCost?: number | null; kras?: string | null;
};
type Shared = {
  org: { name: string; logo: string | null };
  page: { team: { name: string; description: string | null }; seats: Seat[]; pay: boolean; currency: string };
};

/** The token a path opens, or null for the portal itself. */
export const sharedToken = (pathname: string): string | null => /^\/s\/([A-Za-z0-9_-]+)\/?$/.exec(pathname)?.[1] ?? null;

const sitter = (s: Seat): string => s.person ?? (s.incomingName ? `${s.incomingName} is joining` : s.status === 'filled' ? '' : 'Open seat');

function SeatCard({ seat, parent, currency, onClose }: Readonly<{ seat: Seat; parent?: Seat; currency: string; onClose: () => void }>) {
  return (
    <Card>
      <Stack spacing={1.5} role="region" aria-label="Seat">
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="h6" component="h2" sx={{ flex: 1 }}>{seat.title}</Typography>
          <StatusChip label={label(SEAT_STATUS, seat.status)} tone={seat.status === 'filled' ? 'good' : 'warn'} />
        </Stack>
        <KeyValues items={[
          ['Kind', label(SEAT_KIND, seat.kind)], ['Person', sitter(seat)], ['Reports to', parent?.title ?? ''], ['Department', seat.department ?? ''], ['Employment', seat.employment ?? ''],
          ...(typeof seat.monthlyCost === 'number' ? [['Monthly cost', formatMoney(seat.monthlyCost, currency)] as [string, string]] : []),
        ]} />
        {seat.responsibilities && <Typography sx={{ whiteSpace: 'pre-wrap' }}>{seat.responsibilities}</Typography>}
        <PayFacts pay={parseJson<SeatPay[]>(seat.payLines, [])} currency={currency} />
        <ScorecardFacts kras={parseJson<Kra[]>(seat.kras, [])} />
        <Box><Button color="inherit" onClick={onClose}>Close</Button></Box>
      </Stack>
    </Card>
  );
}

function Chart({ data }: Readonly<{ data: Shared }>) {
  const { team, seats, pay, currency } = data.page;
  const [selected, setSelected] = useState<string | null>(null);
  const seat = seats.find((s) => s.id === selected);
  const nodes: TreeNode[] = seats.map((s) => ({
    id: s.id, parentId: s.parent, title: s.title, subtitle: [label(SEAT_KIND, s.kind), sitter(s)].filter(Boolean).join(' · '),
    badge: label(SEAT_STATUS, s.status), muted: s.status !== 'filled', order: s.sortOrder ?? 0,
  }));
  const cost = (status: string) => seats.filter((s) => s.status === status).reduce((sum, s) => sum + (s.monthlyCost ?? 0), 0);
  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ gap: 1, alignItems: 'center' }}>
        {data.org.logo && <Avatar src={data.org.logo} alt="" variant="rounded" />}
        <Typography variant="body2" color="text.secondary">{data.org.name}</Typography>
      </Stack>
      <Typography variant="h1" sx={{ overflowWrap: 'anywhere' }}>{team.name}</Typography>
      {team.description && <Typography color="text.secondary">{team.description}</Typography>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }} role="group" aria-label="Team">
        <Stat label="Seats" value={String(seats.length)} />
        <Stat label="Open seats" value={String(seats.filter((s) => s.status === 'vacant').length)} />
        {pay && <Stat label="Monthly cost of filled seats" value={formatMoney(cost('filled'), currency)} />}
        {pay && <Stat label="Monthly cost when open seats fill" value={formatMoney(cost('filled') + cost('vacant'), currency)} />}
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: seat ? 'minmax(0, 3fr) minmax(0, 2fr)' : 'minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
        <TreeEditor nodes={nodes} selected={selected} onSelect={(n) => setSelected(n.id)} empty="This team has no seats yet." />
        {seat && <SeatCard seat={seat} parent={seats.find((s) => s.id === seat.parent)} currency={currency} onClose={() => setSelected(null)} />}
      </Box>
    </Stack>
  );
}

function closed(error: Error): string {
  const gone = error instanceof ApiError && error.status < 500 && error.status !== 429;
  return gone ? 'This link does not work any more. Ask the person who sent it for a new one.' : 'The page could not be opened. Please try again in a moment.';
}

export function PublicChart({ token }: Readonly<{ token: string }>) {
  const state = useApi<Shared>(`/api/t/${encodeURIComponent(token)}`);
  return (
    <ColorModeProvider>
      <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: { xs: 2, sm: 4 }, px: 2 }}>
        <Paper variant="outlined" component="main" sx={{ maxWidth: 1080, mx: 'auto', p: { xs: 2, sm: 4 } }}>
          {state.error && <Alert severity="info">{closed(state.error)}</Alert>}
          {!state.error && (state.data ? <Chart data={state.data} /> : <Loading />)}
        </Paper>
      </Box>
    </ColorModeProvider>
  );
}
