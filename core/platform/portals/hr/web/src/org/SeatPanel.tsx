/** The seat picked on the chart: who sits in it, what it pays and how it is measured. */
import { Card, KeyValues, StatusChip, formatMoney, sectionPath, useChoices } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Divider from '@mui/material/Divider';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { num, text, type Rec } from '../api.ts';
import { KPI_EVERY, PAY_EVERY, PAY_KIND, SEAT_KIND, SEAT_STATUS, label } from '../labels.ts';
import { krasOf, payOf, type Kpi, type SeatPay } from './seat.ts';

function Part({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <Box>
      <Divider sx={{ mb: 1 }} />
      <Typography variant="subtitle2" sx={{ mb: 0.5 }}>{title}</Typography>
      {children}
    </Box>
  );
}

/** A name on the left and a figure on the right, with a quiet line under them. */
function Line({ name, value, about }: Readonly<{ name: string; value: string; about: string }>) {
  return (
    <Box component="li" sx={{ listStyle: 'none', py: 0.5 }}>
      <Stack direction="row" spacing={1} sx={{ justifyContent: 'space-between' }}>
        <Typography variant="body2" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{name}</Typography>
        <Typography variant="body2" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{value}</Typography>
      </Stack>
      {about && <Typography variant="caption" color="text.secondary" component="div">{about}</Typography>}
    </Box>
  );
}

const given = (value: number | null | undefined): value is number => value !== null && value !== undefined;

/** "Variable · A month · from ₹0 · up to ₹12,000 · On target" */
const aboutPay = (l: SeatPay) =>
  [label(PAY_KIND, l.kind), label(PAY_EVERY, l.every), given(l.min) && `from ${formatMoney(l.min)}`, given(l.max) && `up to ${formatMoney(l.max)}`, l.note].filter(Boolean).join(' · ');
const aboutKpi = (k: Kpi) => [given(k.target) && `Target ${[k.target, k.unit].filter((v) => v !== null && v !== undefined && v !== '').join(' ')}`, label(KPI_EVERY, k.every)].filter(Boolean).join(' · ');

const LIST = { m: 0, p: 0 } as const;

export function SeatPanel({ org, seat, person, parent, onEdit, onPay, onScorecard, onRemove, onClose }: Readonly<{
  org: string; seat: Rec; person?: string; parent?: Rec; onEdit: () => void; onPay: () => void; onScorecard: () => void; onRemove: () => void; onClose: () => void;
}>) {
  const employment = useChoices('team-seats', 'employmentType');
  const pay = payOf(seat);
  const kras = krasOf(seat);
  const cost = num(seat, 'monthlyCost');
  return (
    <Card>
      <Stack spacing={1.5} role="region" aria-label="Seat">
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="h6" sx={{ flex: 1 }}>{text(seat, 'title')}</Typography>
          <StatusChip label={label(SEAT_STATUS, seat.values.status)} tone={text(seat, 'status') === 'filled' ? 'good' : 'warn'} />
        </Stack>
        <KeyValues items={[
          ['Kind', label(SEAT_KIND, seat.values.kind)],
          ['Person', person && <Link component={RouterLink} to={`${sectionPath(org, 'people')}?employee=${encodeURIComponent(text(seat, 'person'))}`}>{person}</Link>],
          ...(text(seat, 'incomingName') ? [['Who is joining', text(seat, 'incomingName')] as [string, string]] : []),
          ['Reports to', text(parent, 'title')],
          ['Department', text(seat, 'department')],
          ['Employment', employment.label(seat.values.employmentType)],
          ['Monthly cost', cost === null ? '' : formatMoney(cost)],
        ]} />
        {text(seat, 'responsibilities') && <Typography sx={{ whiteSpace: 'pre-wrap' }}>{text(seat, 'responsibilities')}</Typography>}
        {text(seat, 'notes') && <Typography color="text.secondary" sx={{ whiteSpace: 'pre-wrap' }}>{text(seat, 'notes')}</Typography>}
        {pay.length > 0 && (
          <Part title="Pay">
            <Box component="ul" aria-label="Pay" sx={LIST}>{pay.map((l, i) => <Line key={i} name={l.label} value={formatMoney(l.amount)} about={aboutPay(l)} />)}</Box>
          </Part>
        )}
        {kras.length > 0 && (
          <Part title="Scorecard">
            <Stack spacing={1}>
              {kras.map((k, i) => (
                <Box key={i}>
                  <Box component="ul" aria-label={k.title} sx={LIST}>
                    <Line name={k.title} value={`${k.weight}%`} about={k.description ?? ''} />
                    <Box component="li" sx={{ listStyle: 'none', pl: 2 }}>
                      <Box component="ul" aria-label={`KPIs of ${k.title}`} sx={LIST}>{k.kpis.map((p, j) => <Line key={j} name={p.name} value={`${p.weight}%`} about={aboutKpi(p)} />)}</Box>
                    </Box>
                  </Box>
                </Box>
              ))}
            </Stack>
          </Part>
        )}
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          <Button variant="outlined" color="inherit" onClick={onEdit}>Edit seat</Button>
          <Button variant="outlined" color="inherit" onClick={onPay}>Edit pay</Button>
          <Button variant="outlined" color="inherit" onClick={onScorecard}>Edit scorecard</Button>
          <Button color="error" onClick={onRemove}>Remove seat</Button>
          <Button color="inherit" onClick={onClose}>Close</Button>
        </Stack>
      </Stack>
    </Card>
  );
}
