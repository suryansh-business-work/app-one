/** The seat picked on the chart: who sits in it, what it pays and how it is measured. */
import { Card, KeyValues, StatusChip, formatMoney, sectionPath, useChoices } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { Link as RouterLink } from 'react-router-dom';
import { num, text, type Rec } from '../api.ts';
import { SEAT_KIND, SEAT_STATUS, label } from '../labels.ts';
import { PayFacts, ScorecardFacts } from './SeatFacts.tsx';
import { krasOf, payOf } from './seat.ts';

export function SeatPanel({ org, seat, person, parent, onEdit, onPay, onScorecard, onRemove, onClose }: Readonly<{
  org: string; seat: Rec; person?: string; parent?: Rec; onEdit: () => void; onPay: () => void; onScorecard: () => void; onRemove: () => void; onClose: () => void;
}>) {
  const employment = useChoices('team-seats', 'employmentType');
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
        <PayFacts pay={payOf(seat)} />
        <ScorecardFacts kras={krasOf(seat)} />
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
