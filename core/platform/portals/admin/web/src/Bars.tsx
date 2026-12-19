/** Counts as bars, each one a part of the same total. */
import { Card } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { Empty } from './common.tsx';

export type Bar = { label: string; count: number };

export function Bars({ title, bars, total, empty = 'No members yet.' }: Readonly<{ title: string; bars: Bar[]; total: number; empty?: string }>) {
  return (
    <Box sx={{ flex: 1, width: '100%' }}>
      <Card title={title}>
        {bars.length === 0 ? <Empty>{empty}</Empty> : (
          <Stack spacing={1}>
            {bars.map((b) => (
              <Box key={b.label}>
                <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography variant="body2">{b.label}</Typography>
                  <Typography variant="body2" color="text.secondary">{`${b.count} of ${total}`}</Typography>
                </Stack>
                <LinearProgress variant="determinate" value={(b.count / total) * 100} aria-label={`${title}: ${b.label}`} />
              </Box>
            ))}
          </Stack>
        )}
      </Card>
    </Box>
  );
}
