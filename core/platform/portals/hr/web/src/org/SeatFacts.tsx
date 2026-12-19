/** What a seat pays and how it is measured, to read: on the desk's chart and on a shared one. */
import { formatMoney } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { KPI_EVERY, PAY_EVERY, PAY_KIND, label } from '../labels.ts';
import type { Kpi, Kra, SeatPay } from './seat.ts';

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
const aboutPay = (l: SeatPay, money: (amount: number) => string) =>
  [label(PAY_KIND, l.kind), label(PAY_EVERY, l.every), given(l.min) && `from ${money(l.min)}`, given(l.max) && `up to ${money(l.max)}`, l.note].filter(Boolean).join(' · ');
const aboutKpi = (k: Kpi) => [given(k.target) && `Target ${[k.target, k.unit].filter((v) => v !== null && v !== undefined && v !== '').join(' ')}`, label(KPI_EVERY, k.every)].filter(Boolean).join(' · ');

const LIST = { m: 0, p: 0 } as const;

export function PayFacts({ pay, currency }: Readonly<{ pay: SeatPay[]; currency?: string }>) {
  const money = (amount: number) => formatMoney(amount, currency);
  if (pay.length === 0) return null;
  return (
    <Part title="Pay">
      <Box component="ul" aria-label="Pay" sx={LIST}>{pay.map((l, i) => <Line key={i} name={l.label} value={money(l.amount)} about={aboutPay(l, money)} />)}</Box>
    </Part>
  );
}

export function ScorecardFacts({ kras }: Readonly<{ kras: Kra[] }>) {
  if (kras.length === 0) return null;
  return (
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
  );
}
