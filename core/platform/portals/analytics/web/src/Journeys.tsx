import { Card, ScrollBox, SectionHeader, usePortal, useApi } from '@dashapp/platform-ui';
import Autocomplete from '@mui/material/Autocomplete';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { analyticsApi, type JourneysAnswer } from './api.ts';
import { formatFigure } from './format.ts';
import { PeriodBar, usePeriod } from './Period.tsx';
import { Loaded, Truncated } from './Shared.tsx';

const LENGTHS = [2, 3, 4, 5, 6];

/** Journeys: the paths visits take through the screens, from their start or from one screen, the most travelled first. */
export function Journeys({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const { period, setPeriod, query } = usePeriod();
  const [start, setStart] = useState<string | null>(null);
  const [length, setLength] = useState(4);
  const state = useApi<JourneysAnswer>(`${analyticsApi(org.slug, 'journeys')}?${query}&length=${length}${start ? `&start=${encodeURIComponent(start)}` : ''}`);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The paths people take, screen by screen. The same screen twice in a row counts once." actions={<PeriodBar value={period} onChange={setPeriod} platforms />} />
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <Autocomplete
          size="small"
          options={(state.data?.screens ?? []).map((s) => s.key)}
          value={start}
          onChange={(_, next) => setStart(next)}
          renderInput={(params) => <TextField {...params} label="Starting from" placeholder="The first screen" slotProps={{ ...params.slotProps, inputLabel: { ...params.slotProps.inputLabel, shrink: true } }} />}
          sx={{ width: 260 }}
        />
        <TextField select size="small" label="Screens to follow" value={String(length)} onChange={(e) => setLength(Number(e.target.value))} sx={{ minWidth: 150 }}>
          {LENGTHS.map((n) => <MenuItem key={n} value={String(n)}>{n}</MenuItem>)}
        </TextField>
      </Stack>
      <Loaded state={state}>
        {(d) => (
          <Stack spacing={2}>
            <Truncated truncated={d.truncated} />
            <Card title={`${d.sessions.toLocaleString()} visits with a path`}>
              {d.journeys.length === 0 ? (
                <Typography variant="body2" color="text.secondary">No visit opened a screen in this period.</Typography>
              ) : (
                <ScrollBox label="Journeys">
                  <Table size="small" aria-label="Journeys">
                    <TableHead>
                      <TableRow><TableCell>Path</TableCell><TableCell>Then</TableCell><TableCell align="right">Visits</TableCell><TableCell align="right">People</TableCell><TableCell align="right">Share</TableCell></TableRow>
                    </TableHead>
                    <TableBody>
                      {d.journeys.map((j) => {
                        const path = j.screens.join(' → ');
                        return (
                          <TableRow key={`${path}|${String(j.ended)}`}>
                            <TableCell sx={{ overflowWrap: 'anywhere' }}>{path}</TableCell>
                            <TableCell>{j.ended ? 'Left' : 'Went on'}</TableCell>
                            <TableCell align="right">{j.sessions.toLocaleString()}</TableCell>
                            <TableCell align="right">{j.people.toLocaleString()}</TableCell>
                            <TableCell align="right">{formatFigure(j.share, 'percent')}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </ScrollBox>
              )}
            </Card>
          </Stack>
        )}
      </Loaded>
    </Stack>
  );
}
