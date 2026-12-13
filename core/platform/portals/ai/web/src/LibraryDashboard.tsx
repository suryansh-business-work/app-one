import { Card, SectionHeader, Stat, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import { useState } from 'react';
import { libraryPath, type KindCount, type Library } from './api.ts';
import { AdminsOnly, AREAS, Columns, count, Empty, Figures, Loading, Problem, RangePicker, usd, useIsAdmin, when } from './common.tsx';

function KindTable({ rows, label, first }: Readonly<{ rows: KindCount[]; label: string; first: string }>) {
  if (rows.length === 0) return <Empty>No prompts yet.</Empty>;
  return (
    <Table size="small" aria-label={label}>
      <TableHead><TableRow><TableCell>{first}</TableCell><TableCell align="right">Feature prompts</TableCell><TableCell align="right">Library prompts</TableCell></TableRow></TableHead>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.key || '—'}>
            <TableCell>{AREAS[r.key] ?? (r.key || 'Not set')}</TableCell>
            <TableCell align="right">{r.feature}</TableCell>
            <TableCell align="right">{r.library}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const STATUS: Record<string, 'good' | 'warn' | 'neutral'> = { approved: 'good', draft: 'warn', deprecated: 'neutral' };

/** What the prompt library holds: the prompts features send (and which differ from their default text), the shared library, and the usage behind each prompt. */
export function LibraryDashboard({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const [days, setDays] = useState(30);
  const [kind, setKind] = useState<'all' | 'feature' | 'library'>('all');
  const { data, error, reload } = useApi<Library>(admin ? libraryPath(org.slug, days) : null);
  const shown = data?.prompts.filter((p) => kind === 'all' || p.kind === kind) ?? [];

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="The prompts features send and the shared library, with the usage behind each one." actions={admin && <RangePicker value={days} onChange={setDays} />} />
      {!admin ? <AdminsOnly what="the prompt library dashboard" /> : error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : (
        <>
          <Figures>
            <Stat label="Feature prompts" value={count(data.featurePrompts)} hint={`${data.systemPrompts} system, ${data.userPrompts} user`} />
            <Stat label="Changed from default" value={count(data.editedFeaturePrompts)} />
            <Stat label="Library prompts" value={count(data.libraryPrompts)} hint={`${data.approvedLibraryPrompts} approved`} />
            <Stat label="Features with a prompt" value={`${data.featuresWithPrompt} of ${data.featuresTotal}`} />
          </Figures>
          <Columns>
            <Card title="By category"><KindTable rows={data.byCategory} label="Prompts by category" first="Category" /></Card>
            <Card title="By model"><KindTable rows={data.byModel} label="Prompts by model" first="Model" /></Card>
          </Columns>
          <Card
            title="Prompts"
            action={(
              <ToggleButtonGroup size="small" exclusive value={kind} aria-label="Kind" onChange={(_, v: typeof kind | null) => v && setKind(v)}>
                <ToggleButton value="all">All</ToggleButton>
                <ToggleButton value="feature">Feature</ToggleButton>
                <ToggleButton value="library">Library</ToggleButton>
              </ToggleButtonGroup>
            )}
          >
            {shown.length === 0 ? <Empty>No prompts here yet.</Empty> : (
              <Box sx={{ overflowX: 'auto' }}>
                <Table size="small" aria-label="Prompts">
                  <TableHead>
                    <TableRow>
                      <TableCell>Prompt</TableCell><TableCell>Category</TableCell><TableCell>Status</TableCell><TableCell align="right">About tokens</TableCell>
                      <TableCell>Used by</TableCell><TableCell align="right">Calls</TableCell><TableCell align="right">Cost</TableCell><TableCell>Updated</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {shown.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell>
                          {p.title}
                          {p.edited && <> <StatusChip label="Edited" tone="info" /></>}
                        </TableCell>
                        <TableCell>{AREAS[p.category] ?? p.category}</TableCell>
                        <TableCell>{p.status ? <StatusChip label={p.status} tone={STATUS[p.status] ?? 'neutral'} /> : '—'}</TableCell>
                        <TableCell align="right">{count(p.tokenCount)}</TableCell>
                        <TableCell>{p.features.join(', ') || '—'}</TableCell>
                        <TableCell align="right">{count(p.calls)}</TableCell>
                        <TableCell align="right">{usd(p.costUsd)}</TableCell>
                        <TableCell>{when(p.updatedAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            )}
          </Card>
        </>
      )}
    </Stack>
  );
}
