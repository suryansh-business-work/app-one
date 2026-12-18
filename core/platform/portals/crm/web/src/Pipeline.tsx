/**
 * The leads board: one column per stage, filtered by lead type and a search. A card moves on with its "Move to" menu,
 * which offers the stages of the lead's own type; a lost stage asks for the reason. Opening a card goes to the lead's page.
 */
import { sectionPath, SectionHeader, useApi, useDebounced, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { crmPath, filterQuery, num, stagesFor, str, type Card, type PipelineAnswer, type Stage } from './api.ts';
import { Empty, LeadTypeSelect, Loading, Problem, QualificationChip, StageChip } from './common.tsx';
import { setLeadStatus } from './leads/api.ts';
import { StageDialog, type StageChoice } from './leads/StageDialog.tsx';

/** The stages a card may move to: those after the one it is in. */
export function choicesOf(stages: readonly Stage[], current: string): StageChoice[] {
  const at = stages.findIndex((s) => s.key === current);
  return stages.map((s, i) => ({ ...s, allowed: i >= at }));
}

export function Pipeline({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const search = useDebounced(q, 300);
  const board = useApi<PipelineAnswer>(`${crmPath(org.slug)}/pipeline${filterQuery({ type, q: search })}`);
  const [problem, setProblem] = useState<string | null>(null);
  const [losing, setLosing] = useState<{ card: Card; stages: StageChoice[]; current: string; stage: string } | null>(null);

  const move = async (card: Card, stages: StageChoice[], current: string, stage: string) => {
    setProblem(null);
    if (stages.find((s) => s.key === stage)?.outcome === 'lost') return setLosing({ card, stages, current, stage });
    try {
      await setLeadStatus(org.slug, card.id, stage, card.version);
      board.reload();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The move failed');
    }
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Every lead by the stage it is in. Owners change the stages, for all lead types or one, under Settings → Lead stages." />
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
                  {col.items.map((card) => {
                    const stages = choicesOf(stagesFor(board.data!, str(card.values.leadType)), col.key);
                    return <LeadCard key={card.id} card={card} stages={stages} current={col.key} to={`${sectionPath(org.slug, 'leads')}/${encodeURIComponent(card.id)}`} onMove={(s) => void move(card, stages, col.key, s)} />;
                  })}
                  {col.total > col.items.length && <Typography variant="caption" color="text.secondary">Showing {col.items.length} of {col.total}. Narrow the filter to see the rest.</Typography>}
                </Stack>
              )}
            </Paper>
          ))}
        </Box>
      )}
      {losing && (
        <StageDialog
          lead={{ id: losing.card.id, name: str(losing.card.values.name), version: losing.card.version }}
          current={losing.current}
          stages={losing.stages}
          initial={losing.stage}
          onClose={() => setLosing(null)}
          onMoved={board.reload}
        />
      )}
    </Stack>
  );
}

function LeadCard({ card, stages, current, to, onMove }: Readonly<{
  card: Card;
  stages: readonly StageChoice[];
  current: string;
  /** The lead's page. */
  to: string;
  onMove: (stage: string) => void;
}>) {
  const v = card.values;
  const score = num(v.score);
  return (
    <Paper variant="outlined" sx={{ p: 1 }}>
      <Link component={RouterLink} variant="subtitle2" to={to}>{str(v.name)}</Link>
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
        {stages.filter((s) => s.key !== current).map((s) => <MenuItem key={s.key} value={s.key} disabled={!s.allowed}>{s.name}</MenuItem>)}
      </TextField>
    </Paper>
  );
}
