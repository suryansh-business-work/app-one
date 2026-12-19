/**
 * Problem reports: what visitors of the status page and colleagues say is broken. Opening one shows its pictures and
 * the like reports, moves it along with what helped, and makes an incident or an issue from it.
 */
import {
  check, DetailDrawer, FieldInput, fileUrl, FormDialog, formatDateTime, KeyValues, moduleApi, ModuleDataTable, PanelSection, recordApi, request, SectionHeader, useConfirm, useParam,
  usePortal, type FileValue, type Module,
} from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRef, useState, type ComponentProps } from 'react';
import { makeFromReport, moveReport, reportPath, reportSummaryPath, str, type ReportDetail, type ReportSummary } from './api.ts';
import { Empty, History, Loaded, Stats, Status, useAct } from './common.tsx';
import { REPORT_STATES, reportMoveSchema, SEVERITIES } from './schemas.ts';

const LIVE = ['status-reports'];
/** What a colleague fills in; the rest is set while the report is worked on. */
const ASKED = ['summary', 'severity', 'service', 'page', 'details', 'screenshots'];

export function Reports({ title }: Readonly<{ title: string }>) {
  const { org, definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'status-reports')!;
  const [opened, setOpened] = useParam('report');
  const [adding, setAdding] = useState(false);
  const refetch = useRef<(() => void) | null>(null);
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="What visitors of the status page and colleagues say is broken. Closing a report says what helped."
        actions={<Button variant="contained" color="inherit" onClick={() => setAdding(true)}>Report a problem</Button>}
      />
      <Loaded<ReportSummary> path={reportSummaryPath(org.slug)} live={LIVE}>
        {(s) => (
          <>
            <Stats items={[['Open', s.open], ['Being looked into', s.investigating], ['High or critical', s.urgent], ['New in 24 hours', s.newToday]]} />
            {s.services.length > 0 && <Typography variant="body2" color="text.secondary">Reported most in 30 days: {s.services.map((x) => `${x.name} (${x.count})`).join(', ')}</Typography>}
          </>
        )}
      </Loaded>
      <ModuleDataTable module={module} tableId="tech-reports" onRowClick={(r) => setOpened(r.id)} refetchRef={refetch} emptyText="Nobody reported a problem." />
      {adding && <NewReport module={module} onClose={() => setAdding(false)} onDone={() => { setAdding(false); refetch.current!(); }} />}
      <DetailDrawer open={opened !== null} onClose={() => setOpened(null)} title="Problem report" width="md">
        {opened && (
          <Loaded<ReportDetail> path={reportPath(org.slug, opened)}>
            {(d, reload) => (
              <Report
                key={`${d.report.id}:${d.report.version}`} detail={d} open={setOpened}
                reload={() => { reload(); refetch.current!(); }} gone={() => { setOpened(null); refetch.current!(); }}
              />
            )}
          </Loaded>
        )}
      </DetailDrawer>
    </Stack>
  );
}

function Report({ detail: { report: r, similar, history }, open, reload, gone }: Readonly<{ detail: ReportDetail; open: (id: string) => void; reload: () => void; gone: () => void }>) {
  const { org } = usePortal();
  const { busy, act } = useAct();
  const confirm = useConfirm();
  const v = r.values;
  const [draft, setDraft] = useState({ status: str(v.status), severity: str(v.severity), resolution: str(v.resolution) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const field = (key: keyof typeof draft, label: string) => ({
    label, value: draft[key], onChange: (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value })), error: Boolean(errors[key]), helperText: errors[key], fullWidth: true,
  });
  const save = () => {
    const checked = check(reportMoveSchema, draft);
    setErrors(checked.ok ? {} : checked.errors);
    if (checked.ok) void act(() => moveReport(org.slug, r.id, { ...checked.value, version: r.version }).then(reload), 'Saved.');
  };
  const remove = async () => {
    const sure = await confirm({ title: 'Delete this report?', message: 'Use this for spam. A report that is solved is better closed, so others find what helped.', confirmLabel: 'Delete', destructive: true });
    if (sure) await act(() => request(`${recordApi(org.slug, 'status-reports', r.id)}?version=${r.version}`, { method: 'DELETE' }).then(gone), 'Deleted.');
  };
  const make = (what: 'incident' | 'issue', label: string) =>
    !v[what] && <Button variant="outlined" color="inherit" disabled={busy} onClick={() => void act(() => makeFromReport(org.slug, r.id, what).then(reload), `The ${what} is made.`)}>{label}</Button>;
  const pictures = Array.isArray(v.screenshots) ? (v.screenshots as FileValue[]) : [];
  return (
    <>
      <PanelSection title={str(v.summary)}>
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', mb: 1 }}>{str(v.details) || 'No more was said.'}</Typography>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
          {pictures.map((p) => (
            <Link key={p.id} href={fileUrl(org.slug, p.id)} target="_blank" rel="noreferrer">
              <Box component="img" src={fileUrl(org.slug, p.id)} alt={p.name} sx={{ height: 120, maxWidth: 240, objectFit: 'cover', borderRadius: 1, display: 'block' }} />
            </Link>
          ))}
        </Stack>
      </PanelSection>
      <PanelSection title="What to do">
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1}>
            <TextField {...field('status', 'State')} select>{REPORT_STATES.map((s) => <MenuItem key={s} value={s}><Status value={s} /></MenuItem>)}</TextField>
            <TextField {...field('severity', 'Severity')} select>{SEVERITIES.map((s) => <MenuItem key={s} value={s}><Status value={s === 'critical' ? 'urgent' : s} /></MenuItem>)}</TextField>
          </Stack>
          <TextField {...field('resolution', 'What helped, or why nothing is done')} multiline minRows={2} />
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
            <Button variant="contained" color="inherit" disabled={busy} onClick={save}>Save</Button>
            {make('incident', 'Make an incident')}
            {make('issue', 'Make an issue')}
            <Button color="error" disabled={busy} onClick={() => void remove()}>Delete</Button>
          </Stack>
        </Stack>
      </PanelSection>
      <PanelSection title="Details">
        <KeyValues
          items={[
            ['Service', str(v.service)], ['Page or screen', str(v.page)], ['Reported by', str(v.reportedBy)], ['Reported', formatDateTime(r.createdAt)],
            ['Incident', r.refs?.incident?.title], ['Issue', r.refs?.issue?.title], ['Closed', str(v.closedAt) && formatDateTime(str(v.closedAt))],
          ]}
        />
      </PanelSection>
      <PanelSection title="Other open reports of this service">
        {similar.length === 0 && <Empty>No other.</Empty>}
        {similar.map((s) => <Button key={s.id} color="inherit" onClick={() => open(s.id)} sx={{ display: 'block', textAlign: 'left' }}>{str(s.values.summary)}</Button>)}
      </PanelSection>
      <PanelSection title="History"><History lines={history} empty="Nobody worked on it yet." /></PanelSection>
    </>
  );
}

type Value = ComponentProps<typeof FieldInput>['value'];

function NewReport({ module, onClose, onDone }: Readonly<{ module: Module; onClose: () => void; onDone: () => void }>) {
  const { org, session } = usePortal();
  const [draft, setDraft] = useState<Record<string, Value>>({ summary: '', severity: 'medium', service: '', page: '', details: '', screenshots: [] });
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Report a problem" submitLabel="Report" onClose={onClose} onFieldErrors={setErrors}
      onSubmit={async () => {
        const said = Object.entries(draft).filter(([, v]) => v !== '');
        await request(moduleApi(org.slug, module.id), { method: 'POST', body: { values: { ...Object.fromEntries(said), reportedBy: session.user.email } } });
        onDone();
      }}
    >
      {module.fields.filter((f) => ASKED.includes(f.key)).map((f) => (
        <FieldInput key={f.key} field={f} module={module.id} value={draft[f.key]!} onChange={(v) => setDraft((d) => ({ ...d, [f.key]: v }))} error={errors[f.key]} />
      ))}
    </FormDialog>
  );
}
