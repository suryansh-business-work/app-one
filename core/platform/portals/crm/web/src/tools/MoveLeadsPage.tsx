/**
 * Tools → Move leads: pick leads of one type in a paged table and move them to another.
 * Fields the target type also has are kept, named equivalents are followed, everything else goes into the notes; the
 * stage is kept or mapped to the nearest earlier one, and the lead is rescored under the target type.
 */
import {
  type DataColumn, DataTable, type FetchRows, Form, formatDateTime, FormDialog, FormSelect, FormSubmit, FormText, notify, SectionHeader, sectionPath, StatusChip,
  type TableSelection, type Tone, usePortal, useSchemaForm,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useCallback, useMemo, useRef, useState } from 'react';
import { labelOf, leadCount, useLeadTypes, useOfferedLeadTypes } from '../common.tsx';
import { moveSchema } from '../schemas.ts';
import { queryString } from '../research/api.ts';
import { Tour, useTour, type TourStep } from '../shared/Tour.tsx';
import { ReplaceChoice } from './ReplaceChoice.tsx';
import { listMovable, MAX_MOVE, moveLeads, type MoveResult, type MoveRow } from './api.ts';

const OUTCOME: Record<MoveResult['rows'][number]['outcome'], { label: string; tone: Tone }> = {
  moved: { label: 'Moved', tone: 'good' },
  skipped: { label: 'Skipped', tone: 'neutral' },
  failed: { label: 'Failed', tone: 'bad' },
};
const INTRO_KEY = 'dashapp.crm.move-leads.intro';

/** "Tick the leads to move", "N selected", or "At most 100 at a time". */
export function pickLine(count: number): { text: string; tooMany: boolean } {
  if (count === 0) return { text: 'Tick the leads to move', tooMany: false };
  if (count > MAX_MOVE) return { text: `At most ${MAX_MOVE} at a time`, tooMany: true };
  return { text: `${count} selected`, tooMany: false };
}

function Intro({ onTour }: Readonly<{ onTour: () => void }>) {
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(INTRO_KEY) !== 'hidden'; } catch { return true; }
  });
  if (!open) return <Box><Button size="small" onClick={onTour}>Start tour</Button></Box>;
  return (
    <Alert
      severity="info"
      aria-label="How moving leads works"
      onClose={() => {
        try { localStorage.setItem(INTRO_KEY, 'hidden'); } catch { /* private mode */ }
        setOpen(false);
      }}
    >
      <AlertTitle>Move leads to another lead type</AlertTitle>
      <Typography variant="body2">A lead added as the wrong type keeps its history, evidence, reminders and messages when it moves.</Typography>
      <Box component="ol" sx={{ m: 0, pl: 2.5 }}>
        <li><Typography variant="body2">Pick the type they are now and the type to move them to.</Typography></li>
        <li><Typography variant="body2">Tick up to {MAX_MOVE} leads in the table.</Typography></li>
        <li><Typography variant="body2">Move them. Values the new type has no field for are kept in each lead's notes.</Typography></li>
      </Box>
      <Button size="small" color="inherit" onClick={onTour} sx={{ mt: 0.5, px: 0 }}>Start tour</Button>
    </Alert>
  );
}

export function MoveLeadsPage({ title }: Readonly<{ title: string }>) {
  const org = usePortal().org.slug;
  const types = useLeadTypes();
  const offered = useOfferedLeadTypes();
  const [picked, setPicked] = useState<MoveRow[]>([]);
  const [confirming, setConfirming] = useState<{ from: string; to: string; reason: string } | null>(null);
  const form = useSchemaForm(moveSchema, { defaultValues: { from: types[0]?.value ?? '', to: '', reason: '' }, onSubmit: setConfirming });
  const { from, to } = form.watch();
  const [result, setResult] = useState<MoveResult | null>(null);
  const [round, setRound] = useState(0);
  const formRef = useRef<HTMLDivElement | null>(null);
  const tableRef = useRef<HTMLDivElement | null>(null);
  const tour = useTour('crm-move-leads');
  const steps = useMemo<TourStep[]>(() => [
    { target: formRef, title: 'Choose the types', body: 'From is the type the leads are now; To is the type they become. Add a reason if you like: it is kept in each lead\'s notes.' },
    { target: tableRef, title: 'Pick the leads', body: `Search, sort and tick up to ${MAX_MOVE} leads, then press Move.` },
  ], []);

  const line = pickLine(picked.length);
  const href = useCallback((url: string) => `${sectionPath(org, 'leads')}${url.replace(/^\/leads/, '')}`, [org]);

  const fetchRows = useCallback<FetchRows<MoveRow>>((q, signal) => listMovable(org, queryString(q, { from }), signal), [org, from]);
  const onSelection = useCallback((s: TableSelection<MoveRow> | null) => setPicked(s?.kind === 'rows' ? s.rows : []), []);
  const columns = useMemo<DataColumn<MoveRow>[]>(() => [
    { field: 'name', header: 'Lead', sortable: true, hideable: false, minWidth: 180 },
    { field: 'place', header: 'Area, city', sortable: false, render: (r) => r.place || '—' },
    { field: 'city', header: 'City', sortable: true, filterable: true, hidden: true },
    { field: 'stage', header: 'Status', sortable: true, render: (r) => r.stage || '—' },
    { field: 'owner', header: 'Owner', sortable: true, render: (r) => r.owner || 'Unassigned' },
    { field: 'score', header: 'Quality', type: 'number', sortable: true, render: (r) => (r.score === null ? '—' : String(Math.round(r.score))) },
    { field: 'createdAt', header: 'Added', type: 'datetime', sortable: true, render: (r) => formatDateTime(r.createdAt) },
  ], []);

  const changeFrom = (value: string) => {
    if (to === value) form.setValue('to', '');
    setPicked([]);
  };

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Move leads that were added as the wrong type." actions={<ReplaceChoice />} />
      <Intro onTour={tour.start} />
      <Box ref={formRef}>
        <Form form={form}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ alignItems: { md: 'flex-start' } }}>
            <FormSelect name="from" size="small" label="From" options={types} onChange={changeFrom} sx={{ width: { md: 180 }, flexShrink: 0 }} />
            <FormSelect name="to" size="small" label="To" hint=" " options={offered.map((o) => ({ ...o, disabled: o.value === from }))} sx={{ width: { md: 180 }, flexShrink: 0 }} />
            <FormText name="reason" size="small" label="Reason (optional)" hint="Kept in each lead's notes." />
            <Stack spacing={0.5} sx={{ flexShrink: 0 }}>
              <FormSubmit disabled={picked.length === 0 || line.tooMany}>{`Move ${leadCount(picked.length)}`}</FormSubmit>
              <Typography variant="caption" role="status" color={line.tooMany ? 'error' : 'text.secondary'}>{line.text}</Typography>
            </Stack>
          </Stack>
        </Form>
      </Box>
      {result && (
        <Alert severity={result.failed > 0 ? 'warning' : 'success'} onClose={() => setResult(null)} aria-label="How the move went">
          <AlertTitle>How the move went</AlertTitle>
          <Typography variant="body2">{`${result.moved} moved, ${result.skipped} skipped, ${result.failed} failed.`}</Typography>
          <Stack component="ul" spacing={0.75} sx={{ m: 0, mt: 1, pl: 0, listStyle: 'none' }}>
            {result.rows.map((r) => (
              <li key={r.id}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <StatusChip label={OUTCOME[r.outcome].label} tone={OUTCOME[r.outcome].tone} />
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{r.name || r.id}</Typography>
                  {r.outcome !== 'failed' && r.openUrl && <Link href={href(r.openUrl)} variant="body2">Open lead</Link>}
                </Stack>
                {(r.reason || r.carried.length > 0) && (
                  <Typography variant="caption" color="text.secondary">
                    {[r.reason, r.carried.length ? `Kept in its notes: ${r.carried.join(', ')}` : ''].filter(Boolean).join(' ')}
                  </Typography>
                )}
              </li>
            ))}
          </Stack>
        </Alert>
      )}
      <Box ref={tableRef}>
        {from && (
          <DataTable<MoveRow>
            key={`${from}:${round}`}
            tableId={`crm-move-leads-${from}`}
            ariaLabel="Leads to move"
            columns={columns}
            fetchRows={fetchRows}
            getRowId={(r) => r.id}
            rowLabel={(r) => r.name || r.id}
            selectable
            onSelectionChange={onSelection}
            defaultSort={{ field: 'createdAt', dir: 'desc' }}
            searchPlaceholder="Search by name, city, phone or email"
            emptyText={`No ${labelOf(types, from).toLowerCase()} leads.`}
            exportFormats={[]}
          />
        )}
      </Box>
      {confirming && (
        <FormDialog
          title={`Move ${leadCount(picked.length)} from ${labelOf(types, confirming.from)} to ${labelOf(types, confirming.to)}?`}
          description="Values the new type has no field for are kept in each lead's notes. The leads keep their history and are scored again under the new type."
          submitLabel="Move"
          busyLabel="Moving…"
          onClose={() => setConfirming(null)}
          onSubmit={async () => {
            const answer = await moveLeads(org, { ...confirming, leadIds: picked.map((r) => r.id) });
            setResult(answer);
            notify(`${answer.moved} moved, ${answer.skipped} skipped, ${answer.failed} failed.`, answer.failed > 0 ? 'warning' : 'success');
            setPicked([]);
            setRound((n) => n + 1);
            setConfirming(null);
          }}
        >
          <Typography variant="body2">{`Moving: ${picked.slice(0, 5).map((r) => r.name).join(', ')}${picked.length > 5 ? ` and ${picked.length - 5} more` : ''}.`}</Typography>
        </FormDialog>
      )}
      <Tour steps={steps} step={tour.step} go={tour.go} />
    </Stack>
  );
}
