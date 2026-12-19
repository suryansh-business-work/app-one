import { Card, ScrollBox, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { analyticsApi, type Estimate, type LookBack, type PredictionsAnswer } from './api.ts';
import { personLabel, when } from './format.ts';
import { Profile } from './Person.tsx';
import { halves, Loaded, Truncated } from './Shared.tsx';

/** "Two weeks ago this picked 12 people, and 9 of them (75%) did not come back. Of the 8 others, 0%." */
export function lookBackLine(b: LookBack | undefined, days: number, cameTrue: string): string {
  if (!b) return `Not enough data yet to say how often this is right: it needs the weeks before the last ${days} days.`;
  if (b.picked === 0) return `${days} days ago this estimate would have picked nobody, so there is nothing to check it against.`;
  const others = b.othersRate === null ? '' : ` Of the ${b.others} others, ${b.othersRate}%.`;
  return `How it did: ${days} days ago it would have picked ${b.picked} people, and ${b.cameTrue} of them (${b.cameTrueRate}%) ${cameTrue}.${others}`;
}

type ListProps = Readonly<{ title: string; people: Estimate[]; chance: 'leaving' | 'goal'; total: number; back: string; empty: string }>;

function EstimateList({ title, people, chance, total, back, empty }: ListProps) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card title={title} action={<Chip size="small" variant="outlined" label="Estimate" />}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{back}</Typography>
      {people.length === 0 ? <Typography variant="body2">{empty}</Typography> : (
        <>
          <ScrollBox label={title}>
            <Table size="small" aria-label={title}>
              <TableHead><TableRow><TableCell>Person</TableCell><TableCell align="right">Chance</TableCell><TableCell>Why</TableCell><TableCell>Last seen</TableCell></TableRow></TableHead>
              <TableBody>
                {people.map((p) => (
                  <TableRow key={p.actor}>
                    <TableCell><Button size="small" color="inherit" sx={{ textTransform: 'none' }} onClick={() => setOpen(p.actor)}>{personLabel(p.actor)}</Button></TableCell>
                    <TableCell align="right">{`about ${p[chance]}%`}</TableCell>
                    <TableCell>{p.reasons.join('. ')}</TableCell>
                    <TableCell>{when(p.lastSeenAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollBox>
          {total > people.length && <Typography variant="caption" color="text.secondary">{`The first ${people.length} of ${total.toLocaleString()}.`}</Typography>}
        </>
      )}
      {open && <Profile actor={open} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function Lists({ d }: Readonly<{ d: PredictionsAnswer }>) {
  return (
    <Stack spacing={2}>
      <Alert severity="info">
        These are estimates, not facts. They are worked out from how often people came in the last {d.looksAtDays} days, the trouble they had and the goals they reached ({d.goals.join(', ') || 'no goal events are set'}), and look {d.aheadDays} days ahead.
      </Alert>
      <Truncated truncated={d.truncated} />
      <Box sx={halves}>
        <EstimateList
          title="May not come back" people={d.mayLeave!} chance="leaving" total={d.leaving!} back={lookBackLine(d.lookBack?.leaving, d.aheadDays, 'did not come back')}
          empty={`Nobody of ${d.people.toLocaleString()} looks like leaving.`}
        />
        <EstimateList
          title="May reach a goal soon" people={d.mayReach!} chance="goal" total={d.reaching!} back={lookBackLine(d.lookBack?.reaching, d.aheadDays, 'reached a goal')}
          empty="Nobody stands out at the moment."
        />
      </Box>
    </Stack>
  );
}

/** Who may stop coming and who may reach a goal soon: estimates, with their reasons and how often they were right. */
export function Predictions({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const state = useApi<PredictionsAnswer>(analyticsApi(org.slug, 'predictions'));
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Who may stop coming, and who may reach a goal in the next two weeks. People who never signed in are left out." />
      <Loaded state={state}>
        {(d) => (d.enough ? <Lists d={d} /> : (
          <Alert severity="info">{`Not enough data yet: an estimate needs ${d.needed} signed-in people in the last ${d.looksAtDays} days, and there were ${d.people}.`}</Alert>
        ))}
      </Loaded>
    </Stack>
  );
}
