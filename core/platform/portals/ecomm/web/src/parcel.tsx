/** What staff and shoppers see of a parcel alike: the names of its status, its times and the places it was seen at. */
import { formatDateTime } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

export type ParcelStep = { at: string; text: string; place: string };

export const PARCEL_LABELS: Record<string, string> = {
  asked: 'Being booked', failed: 'Not booked', booked: 'Booked', 'picked-up': 'Fetched by the courier', 'in-transit': 'On its way', 'out-for-delivery': 'Out for delivery',
  'failed-delivery': 'Could not be delivered', delivered: 'Delivered', returning: 'Coming back', returned: 'Came back', lost: 'Lost', cancelled: 'Cancelled',
};

/** A courier's time as people read it; a text that is no time stays as it is. */
export const courierTime = (at: string): string => (Number.isNaN(Date.parse(at)) ? at : formatDateTime(at));

/** Where the courier saw the parcel, newest first as the courier sends it. */
export function ParcelSteps({ steps }: Readonly<{ steps: readonly ParcelStep[] }>) {
  return (
    <Box component="ol" aria-label="Where the parcel was" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 0.75 }}>
      {steps.map((s, i) => (
        <Typography key={`${s.at}-${i}`} component="li" variant="body2" sx={{ overflowWrap: 'anywhere' }}>
          {[s.at && courierTime(s.at), s.text, s.place].filter(Boolean).join(' · ')}
        </Typography>
      ))}
    </Box>
  );
}
