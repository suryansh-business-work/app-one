/**
 * The leads board: one column per stage of the organization's pipeline, filtered by lead type and a search. Each
 * card moves on with its "Move to" menu; opening a card shows the lead (`?lead=<id>`).
 */
import { SectionHeader, useApi, useDebounced, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { crmPath, filterQuery, moveStage, num, str, type Card, type PipelineAnswer } from './api.ts';
import { Empty, LeadTypeSelect, Loading, Problem, QualificationChip, StageChip, useParam } from './common.tsx';
import { LeadDetail } from './LeadDetail.tsx';

export function Pipeline({ title }: Readonly<{ title: string }>) {
  const [lead, setLead] = useParam('lead');
  if (lead) return <LeadDetail id={lead} onBack={() => setLead(null)} />;
  return <Board title={title} open={setLead} />;
}

function Board({ title, open }: Readonly<{ title: string; open: (id: string) => void }>) {
  const { org } = usePortal();
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const search = useDebounced(q, 300);
  const board = useApi<PipelineAnswer>(`${crmPath(org.slug)}/pipeline${filterQuery({ type, q: search })}`);
  const [problem, setProblem] = useState<string | null>(null);

  const move = async (card: Card, stage: string) => {
    setProblem(null);
    try {
      await moveStage(org.slug, card.id, { stage, version: card.version });
      board.reload();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The move failed');
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Every lead by the stage it is in. Owners change the stages under Settings → Lead stages." />
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
        <LeadTypeSelect all value={type} onChange={setType} />
        <TextField size="small" label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, company, email, phone or city" sx={{ minWidth: 260 }} />
      </Stack>
      {problem && <Alert severity="error">{problem}</Alert>}
      {board.error && !board.data && <Problem error={board.error} retry={board.reload} />}
      {board.loading && !board.data && <Loading />}
      {board.data && (
        <Box sx={{ display: 'flex', gap: 1.5, overflowX: 'auto', pb: 1 }} role="list" aria-label="Pipeline">
          {board.data.columns.map((col) => (
            <Paper key={col.key || 'none'} variant="outlined" role="listitem" aria-label={col.name} sx={{ minWidth: 250, maxWidth: 280, p: 1.25, flexShrink: 0 }}>
              <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mb: 1 }}>
                <StageChip name={col.name} tone={col.tone} />
                <Typography variant="body2" color="text.secondary">{col.total}</Typography>
              </Stack>
              {col.items.length === 0 ? <Empty>No leads here.</Empty> : (
                <Stack spacing={1}>
                  {col.items.map((card) => (
                    <LeadCard key={card.id} card={card} stages={board.data!.stages.map((s) => ({ key: s.key, name: s.name }))} current={col.key} onOpen={() => open(card.id)} onMove={(s) => void move(card, s)} />
                  ))}
                  {col.total > col.items.length && <Typography variant="caption" color="text.secondary">Showing {col.items.length} of {col.total}. Narrow the filter to see the rest.</Typography>}
                </Stack>
              )}
            </Paper>
          ))}
        </Box>
      )}
    </Stack>
  );
}

function LeadCard({ card, stages, current, onOpen, onMove }: Readonly<{
  card: Card;
  stages: Array<{ key: string; name: string }>;
  current: string;
  onOpen: () => void;
  onMove: (stage: string) => void;
}>) {
  const v = card.values;
  const score = num(v.score);
  return (
    <Paper variant="outlined" sx={{ p: 1 }}>
      <Link component="button" variant="subtitle2" onClick={onOpen} sx={{ textAlign: 'left' }}>{str(v.name)}</Link>
      <Typography variant="caption" color="text.secondary" component="div">
        {[str(v.company), str(v.city)].filter(Boolean).join(' · ') || '—'}
      </Typography>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5, mt: 0.5, flexWrap: 'wrap' }}>
        <QualificationChip value={v.qualification} />
        {score !== null && <Typography variant="caption">{score}/100</Typography>}
      </Stack>
      <TextField
        select
        size="small"
        label="Move to"
        value=""
        onChange={(e) => onMove(e.target.value)}
        fullWidth
        sx={{ mt: 1 }}
      >
        {stages.filter((s) => s.key !== current).map((s) => <MenuItem key={s.key} value={s.key} disabled={stages.findIndex((x) => x.key === s.key) < stages.findIndex((x) => x.key === current)}>{s.name}</MenuItem>)}
      </TextField>
    </Paper>
  );
}
