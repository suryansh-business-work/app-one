/** One team's seats: what they cost, the tree to add and move them in, the seat picked, and undo. */
import { Card, Stat, TreeEditor, descendants, errorMessage, formatMoney, useChoices, type TreeNode } from '@dashapp/platform-ui';
import Redo from '@mui/icons-material/Redo';
import Undo from '@mui/icons-material/Undo';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { num, text, updateRecord, useEvery, type Rec } from '../api.ts';
import { Loaded } from '../common.tsx';
import { SEAT_KIND, SEAT_STATUS, label } from '../labels.ts';
import { useEmployees } from '../people/fields.tsx';
import { useHistory } from './history.ts';
import { PayDialog, RemoveSeatDialog, ScorecardDialog, SeatDialog } from './SeatDialogs.tsx';
import { SeatPanel } from './SeatPanel.tsx';
import { added, changed, costOf, gone } from './seat.ts';

type Open = { form: 'seat'; seat: Rec | null; parent: string | null } | { form: 'pay' | 'scorecard' | 'remove'; seat: Rec };

export function Seats({ org, structure, selected, onSelect }: Readonly<{ org: string; structure: string; selected: string | null; onSelect: (seat: string | null) => void }>) {
  const state = useEvery(org, 'team-seats', { filters: { structure }, sort: { field: 'sortOrder', dir: 'asc' } });
  const people = useEmployees(org);
  const history = useHistory(state.reload);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const names = new Map(people.map((e) => [e.id, text(e, 'name')]));

  const saved = (what: string, before: Rec, after: Rec) => {
    history.push(changed(org, `${what} ${text(before, 'title')}`, before, after));
    close();
    state.reload();
  };
  const move = async (seat: Rec, parent: string | null) => {
    history.setProblem(null);
    try {
      saved('Move', seat, await updateRecord(org, 'team-seats', seat, { parent }));
    } catch (e) {
      history.setProblem(errorMessage(e));
      state.reload();
    }
  };
  /** Who fills a seat, or that it waits for someone. */
  const sitter = (s: Rec) => {
    const incoming = text(s, 'incomingName');
    return names.get(text(s, 'person')) ?? (incoming ? `${incoming} is joining` : text(s, 'status') === 'filled' ? '' : 'Open seat');
  };

  return (
    <Loaded state={state}>
      {(seats) => {
        const byId = (id: string | null) => seats.find((s) => s.id === id);
        const nodes: TreeNode[] = seats.map((s) => ({
          id: s.id,
          parentId: text(s, 'parent') || null,
          title: text(s, 'title'),
          subtitle: [label(SEAT_KIND, s.values.kind), sitter(s)].filter(Boolean).join(' · '),
          badge: label(SEAT_STATUS, s.values.status),
          muted: text(s, 'status') !== 'filled',
          order: num(s, 'sortOrder') ?? 0,
        }));
        const seat = byId(selected);
        return (
          <Stack spacing={2}>
            <CostSummary seats={seats} />
            <Stack direction="row" spacing={1}>
              <StepButton way="Undo" step={history.undoes} disabled={history.busy} onClick={() => void history.go('undo')} />
              <StepButton way="Redo" step={history.redoes} disabled={history.busy} onClick={() => void history.go('redo')} />
            </Stack>
            {history.problem && <Alert severity="error" onClose={() => history.setProblem(null)}>{history.problem}</Alert>}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: seat ? 'minmax(0, 3fr) minmax(0, 2fr)' : 'minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
              {/* The tree offers only real moves of its own cards: to another parent, never into the card's own branch. */}
              <TreeEditor nodes={nodes} selected={selected} onSelect={(n) => onSelect(n.id)} onAdd={(parent) => setOpen({ form: 'seat', seat: null, parent })}
                onMove={(id, parent) => void move(byId(id)!, parent)} empty="No seats yet. Add the first one." />
              {seat && (
                <SeatPanel org={org} seat={seat} person={names.get(text(seat, 'person'))} parent={byId(text(seat, 'parent'))} onClose={() => onSelect(null)}
                  onEdit={() => setOpen({ form: 'seat', seat, parent: null })} onPay={() => setOpen({ form: 'pay', seat })}
                  onScorecard={() => setOpen({ form: 'scorecard', seat })} onRemove={() => setOpen({ form: 'remove', seat })} />
              )}
            </Box>
            {open?.form === 'seat' && (
              <SeatDialog org={org} structure={structure} seat={open.seat} parent={open.parent} onClose={close}
                people={people.filter((p) => text(p, 'status') !== 'exited' || p.id === text(open.seat, 'person'))}
                onDone={(rec) => {
                  if (open.seat) { saved('Edit', open.seat, rec); return; }
                  history.push(added(org, rec));
                  close();
                  onSelect(rec.id);
                  state.reload();
                }} />
            )}
            {open?.form === 'pay' && <PayDialog org={org} seat={open.seat} onClose={close} onDone={(rec) => saved('Pay of', open.seat, rec)} />}
            {open?.form === 'scorecard' && <ScorecardDialog org={org} seat={open.seat} onClose={close} onDone={(rec) => saved('Scorecard of', open.seat, rec)} />}
            {open?.form === 'remove' && (
              <RemoveSeatDialog org={org} seat={open.seat} parent={byId(text(open.seat, 'parent'))} onClose={close}
                direct={nodes.filter((n) => n.parentId === open.seat.id).length} below={descendants(nodes, open.seat.id).size}
                onDone={(withTeam, answer) => {
                  history.push(gone(org, open.seat, withTeam, answer));
                  close();
                  onSelect(null);
                  state.reload();
                }} />
            )}
          </Stack>
        );
      }}
    </Loaded>
  );
}

function StepButton({ way, step, disabled, onClick }: Readonly<{ way: 'Undo' | 'Redo'; step?: string; disabled: boolean; onClick: () => void }>) {
  return (
    <Button size="small" color="inherit" startIcon={way === 'Undo' ? <Undo /> : <Redo />} disabled={disabled || !step} onClick={onClick} aria-label={step ? `${way}: ${step}` : way}>
      {way}
    </Button>
  );
}

/** Counts and monthly cost. Optional seats are counted, never budgeted. */
function CostSummary({ seats }: Readonly<{ seats: Rec[] }>) {
  const employment = useChoices('team-seats', 'employmentType');
  const of = (status: string) => seats.filter((s) => text(s, 'status') === status);
  const filled = of('filled');
  const open = of('vacant');
  const budgeted = seats.filter((s) => text(s, 'status') !== 'optional');
  const types = [...new Set(budgeted.map((s) => text(s, 'employmentType')))]
    .map((type) => { const mine = budgeted.filter((s) => text(s, 'employmentType') === type); return { type, seats: mine.length, cost: costOf(mine) }; })
    .sort((a, b) => b.cost - a.cost);
  return (
    <Stack spacing={1.5}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }} role="group" aria-label="Team cost">
        <Stat label="Seats" value={String(seats.length)} />
        <Stat label="Open seats" value={String(open.length)} />
        <Stat label="Monthly cost of filled seats" value={formatMoney(costOf(filled))} />
        <Stat label="Monthly cost when open seats fill" value={formatMoney(costOf(filled) + costOf(open))} />
      </Box>
      {types.length > 1 && (
        <Card title="Monthly cost by employment">
          <Stack component="ul" spacing={0.5} sx={{ m: 0, p: 0, listStyle: 'none' }} aria-label="Monthly cost by employment">
            {types.map((t) => (
              <Stack key={t.type} component="li" direction="row" sx={{ justifyContent: 'space-between' }}>
                <Typography variant="body2">{`${employment.label(t.type) || 'Not set'} · ${t.seats === 1 ? '1 seat' : `${t.seats} seats`}`}</Typography>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{formatMoney(t.cost)}</Typography>
              </Stack>
            ))}
          </Stack>
        </Card>
      )}
    </Stack>
  );
}
