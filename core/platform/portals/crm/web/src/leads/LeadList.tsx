/**
 * The leads table (Duncit's lead lists, one for every lead type): server-side search, filters, sort and pages, saved
 * views, the quality ring with its quick view, duplicate chips, email status badges, red rows under 50 points,
 * Nearby, Recalculate scores (a background job) and delete with a confirm.
 */
import {
  createEmailStatusStore, DataTable, EmailStatusBadge, EmailStatusProvider, formatDate, JobsDrawer, notifyError, notifySuccess, ScoreQuickView, SectionHeader, StatusChip,
  useApi, useConfirm, usePortal, type DataColumn, type FetchRows,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useCallback, useMemo, useRef, useState } from 'react';
import { stagesPath, type StagesAnswer } from '../api.ts';
import { labelOf, QualificationChip, StageChip, useLeadTypes } from '../common.tsx';
import { deleteLead, emailStatuses, listLeads, startRescore, tableQuery, verifyEmail, type LeadRow } from './api.ts';
import { distanceText } from './model.ts';
import { NearbyChip, NearbyDialog, resultText, type NearSearch } from './Nearby.tsx';

const str = (v: unknown) => (typeof v === 'string' ? v : '');
export const LOW_QUALITY = 50;

/** High red, Medium amber, Low grey. */
export function PriorityChip({ value, label }: Readonly<{ value: string; label: string }>) {
  if (!value) return null;
  return <StatusChip label={label} tone={value === 'high' ? 'bad' : value === 'medium' ? 'warn' : 'neutral'} />;
}

/** The first contact's mobile (the row's second line). */
export function firstMobile(row: LeadRow): string {
  try {
    const rows = JSON.parse(str(row.values.contacts) || '[]') as Array<{ phone?: string }>;
    return rows.find((c) => c.phone)?.phone ?? str(row.values.phone);
  } catch {
    return str(row.values.phone);
  }
}

export function LeadList({ title, onOpen, onEdit, onNew }: Readonly<{ title: string; onOpen: (id: string) => void; onEdit: (id: string) => void; onNew: () => void }>) {
  const { org, definition } = usePortal();
  const confirm = useConfirm();
  const stages = useApi<StagesAnswer>(stagesPath(org.slug));
  const types = useLeadTypes();
  const [near, setNear] = useState<NearSearch | null>(null);
  const [nearOpen, setNearOpen] = useState(false);
  const [found, setFound] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refetch = useRef<(() => void) | null>(null);
  const store = useMemo(() => createEmailStatusStore(
    async (emails) => {
      const a = await emailStatuses(org.slug, emails);
      return Object.fromEntries(Object.entries(a.statuses).map(([k, v]) => [k, v.status]));
    },
    async (email) => {
      await verifyEmail(org.slug, email);
      const a = await emailStatuses(org.slug, [email]);
      return Object.values(a.statuses)[0]?.status ?? 'unknown';
    },
  ), [org.slug]);

  const leads = definition.modules.find((m) => m.id === 'leads');
  const optionsOf = (key: string) => (leads?.fields.find((f) => f.key === key)?.options ?? []).map((o) => ({ value: o.value, label: o.label }));
  const stageList = stages.data?.stages ?? [];

  const fetchRows = useCallback<FetchRows<LeadRow>>(async (query, signal) => {
    const page = await listLeads(org.slug, tableQuery({ ...query, sort: near && (!query.sort || query.sort.field === 'nextFollowUp') ? { field: 'distanceKm', dir: 'asc' } : query.sort }, near), signal);
    if (near) setFound(resultText(page.total, page.unlocated, near.radiusKm));
    return { rows: page.items, total: page.total };
  }, [org.slug, near]);

  const remove = async (row: LeadRow) => {
    const ok = await confirm({ title: 'Delete this lead?', message: `“${str(row.values.name)}” and its quality data will be deleted.`, confirmLabel: 'Delete', destructive: true });
    if (!ok) return;
    try {
      await deleteLead(org.slug, row.id, row.version);
      notifySuccess('Lead deleted');
      refetch.current?.();
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'Deleting failed');
    }
  };

  const rescore = async () => {
    const ok = await confirm({ title: 'Recalculate every score?', message: 'Every lead is scored again with the published quality model. It runs in the background.', confirmLabel: 'Recalculate' });
    if (!ok) return;
    try {
      await startRescore(org.slug);
      notifySuccess('Recalculating scores. Follow it in Background jobs.');
    } catch (e) {
      notifyError(e instanceof Error ? e.message : 'The job could not start');
    }
  };

  const columns: DataColumn<LeadRow>[] = [
    {
      field: 'name', header: 'Name', hideable: false, minWidth: 200, value: (r) => str(r.values.name),
      render: (r) => (
        <Stack spacing={0.25}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>{str(r.values.name)}</Typography>
            {r.isDuplicate && <Chip size="small" color="warning" label="Duplicate" />}
          </Stack>
          {firstMobile(r) && <Typography variant="caption" color="text.secondary">{firstMobile(r)}</Typography>}
        </Stack>
      ),
    },
    { field: 'leadType', header: 'Type', type: 'enum', options: types, value: (r) => str(r.values.leadType), render: (r) => labelOf(types, str(r.values.leadType)) },
    { field: 'platform', header: 'Platform', type: 'enum', options: optionsOf('platform'), hidden: true, value: (r) => str(r.values.platform) },
    { field: 'email', header: 'Email', value: (r) => str(r.values.email), render: (r) => (str(r.values.email) ? <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}><span>{str(r.values.email)}</span><EmailStatusBadge email={str(r.values.email)} /></Stack> : '') },
    { field: 'city', header: 'City', value: (r) => str(r.values.city) },
    {
      field: 'pipelineStage', header: 'Status', type: 'enum', options: stageList.map((s) => ({ value: s.key, label: s.name })), value: (r) => str(r.values.pipelineStage),
      render: (r) => {
        const s = stageList.find((x) => x.key === r.values.pipelineStage);
        return s ? <StageChip name={s.name} tone={s.tone} /> : str(r.values.pipelineStage);
      },
    },
    { field: 'priority', header: 'Priority', type: 'enum', options: optionsOf('priority'), value: (r) => str(r.values.priority), render: (r) => <PriorityChip value={str(r.values.priority)} label={labelOf(optionsOf('priority'), str(r.values.priority))} /> },
    { field: 'category', header: 'Category', hidden: true, value: (r) => str(r.values.category) },
    { field: 'assigneeName', header: 'Assigned to', value: (r) => r.assigneeName || str(r.values.owner) },
    { field: 'nextFollowUp', header: 'Next follow-up', type: 'date', value: (r) => str(r.values.nextFollowUp) || null, render: (r) => (str(r.values.nextFollowUp) ? formatDate(str(r.values.nextFollowUp)) : '') },
    { field: 'createdAt', header: 'Created', type: 'date', value: (r) => r.createdAt, render: (r) => formatDate(r.createdAt) },
    {
      field: 'score', header: 'Quality score', type: 'number', value: (r) => r.quality?.score ?? null,
      render: (r) => (r.quality ? (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }} data-stop-row-click>
          <ScoreQuickView
            score={r.quality.score}
            max={r.quality.maxScore || 100}
            classification={r.quality.classificationLabel || null}
            factors={r.quality.factors}
            label={`Quality of ${str(r.values.name)}`}
            footer={<Button size="small" onClick={() => onOpen(`${r.id}?tab=quality`)}>Open quality tab</Button>}
          />
          <QualificationChip value={r.quality.qualification} />
        </Stack>
      ) : <Typography variant="caption" color="text.secondary">Not scored</Typography>),
    },
    { field: 'qualification', header: 'Qualification', type: 'enum', hidden: true, options: [{ value: 'qualified', label: 'Qualified' }, { value: 'not-qualified', label: 'Not qualified' }, { value: 'pending-verification', label: 'Pending verification' }], value: (r) => r.quality?.qualification ?? '' },
    { field: 'verification', header: 'Verification', type: 'enum', hidden: true, options: [{ value: 'verified', label: 'Verified' }, { value: 'in-progress', label: 'In progress' }, { value: 'unverified', label: 'Unverified' }], value: (r) => r.quality?.verification ?? '' },
    { field: 'followers', header: 'Followers', type: 'number', hidden: true, value: (r) => (r.values.profile ? (JSON.parse(str(r.values.profile) || '{}') as { followers?: number }).followers ?? null : null) },
    { field: 'members', header: 'Members', type: 'number', hidden: true, value: (r) => (r.values.profile ? (JSON.parse(str(r.values.profile) || '{}') as { members?: number }).members ?? null : null) },
    ...(near ? [{
      field: 'distanceKm', header: 'Distance', type: 'number' as const, value: (r: LeadRow) => r.distanceKm,
      render: (r: LeadRow) => (r.distanceKm === null ? '' : <Tooltip title={`Located by ${r.geoPrecision ?? 'pin'}`}><span>{distanceText(r.distanceKm)} · {(r.geoPrecision ?? 'pin').toUpperCase()}</span></Tooltip>),
    }] : []),
    {
      field: 'actions', header: 'Actions', type: 'actions', render: (r) => (
        <Stack direction="row" data-stop-row-click>
          <Button size="small" onClick={() => onOpen(r.id)}>View</Button>
          <Button size="small" onClick={() => onEdit(r.id)}>Edit</Button>
          <IconButton size="small" color="error" aria-label={`Delete ${str(r.values.name)}`} onClick={() => void remove(r)}>✕</IconButton>
        </Stack>
      ),
    },
  ];

  return (
    <EmailStatusProvider store={store}>
      <Stack spacing={2}>
        <SectionHeader
          title={title}
          description="Every lead, whatever its type. Search, filter and save views; open a lead for its quality, history and follow-ups."
          actions={(
            <Stack direction="row" spacing={1}>
              <JobsDrawer kind="lead-rescore" title="Score recalculations" />
              <Button variant="contained" color="inherit" onClick={onNew}>New lead</Button>
            </Stack>
          )}
        />
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        {near && (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <NearbyChip near={near} onClear={() => { setNear(null); setFound(null); }} />
            {found && <Typography variant="body2" role="status">{found}</Typography>}
          </Stack>
        )}
        <DataTable<LeadRow>
          tableId="crm-leads"
          ariaLabel="Leads"
          columns={columns}
          fetchRows={fetchRows}
          getRowId={(r) => r.id}
          rowLabel={(r) => str(r.values.name)}
          onRowClick={(r) => onOpen(r.id)}
          rowTone={(r) => (r.quality && r.quality.score < LOW_QUALITY ? 'bad' : undefined)}
          defaultSort={{ field: 'nextFollowUp', dir: 'asc' }}
          searchPlaceholder="Search name, city, phone or email"
          refetchRef={refetch}
          emptyText={(
            <Stack spacing={1} sx={{ alignItems: 'center', py: 2 }}>
              <Typography>No leads yet.</Typography>
              <Button variant="outlined" onClick={onNew}>New lead</Button>
            </Stack>
          )}
          toolbarActions={(
            <Stack direction="row" spacing={1}>
              <Button color="inherit" onClick={() => setNearOpen(true)}>Nearby</Button>
              <Button color="inherit" onClick={() => void rescore().catch((e: unknown) => setError(String(e)))}>Recalculate scores</Button>
            </Stack>
          )}
        />
        <NearbyDialog open={nearOpen} initial={near} onClose={() => setNearOpen(false)} onSearch={(n) => setNear(n)} />
      </Stack>
    </EmailStatusProvider>
  );
}
