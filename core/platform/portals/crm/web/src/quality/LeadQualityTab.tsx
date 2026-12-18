/**
 * The lead page's Quality tab: the score with its band, qualification and verification; Recalculate, Reverify, Deep
 * verification and Preview changes; the gates; the breakdown by criterion with each item's evidence and provenance;
 * diagnostics (API trouble apart from evidence problems); findings; and the history of score events.
 */
import { Card, errorMessage, formatDateTime, notifySuccess, ScoreRing, ScrollBox, StatusChip, useApi, useJob } from '@dashapp/platform-ui';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Collapse from '@mui/material/Collapse';
import IconButton from '@mui/material/IconButton';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { Fragment, useState, type ReactNode } from 'react';
import { Loading, Problem } from '../common.tsx';
import { historyPath, qualityPath, recalculate, reverify, type Diagnostic, type ItemRow, type LeadQuality, type Provenance, type QualityEvent } from './api.ts';
import { EvidenceDialog } from './EvidenceDialog.tsx';
import { checkLabel, DIAGNOSTICS, ORIGINS, QUALIFICATION, signed, statusOf, TRIGGERS, VERIFICATION, VIA } from './labels.ts';
import { PreviewDialog } from './PreviewDialog.tsx';

const HISTORY_LIMIT = 200;

function Fact({ label, value }: Readonly<{ label: string; value: ReactNode }>) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="caption" color="text.secondary" component="div">{label}</Typography>
      <Typography variant="body2" component="div">{value}</Typography>
    </Box>
  );
}

/** Whether an outside observation is past its trust date. */
export const isExpired = (iso: string | null | undefined, now = Date.now()): boolean => Boolean(iso) && new Date(iso!).getTime() < now;

/** One item's evidence: what proves it, its sources, notes, any conflict, where it came from and who decided. */
export function EvidencePanel({ evidence }: Readonly<{ evidence: Provenance | null }>) {
  if (!evidence) return <Typography variant="body2" color="text.secondary">No evidence recorded yet.</Typography>;
  const more = (evidence.sources ?? []).filter((s) => s !== evidence.source);
  return (
    <Stack spacing={0.75} aria-label="Item evidence">
      <Typography variant="body2">{evidence.evidence || evidence.note || '—'}</Typography>
      {evidence.conflict && <Alert severity="warning">{evidence.conflict}</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, minmax(0, 1fr))' }, gap: 1 }}>
        <Fact label="Source" value={evidence.source ? <Link href={evidence.source} target="_blank" rel="noreferrer">{evidence.source}</Link> : '—'} />
        <Fact label="Decided by" value={`${evidence.auto ? 'Automatic check' : evidence.by}${evidence.via ? ` · ${VIA[evidence.via] ?? evidence.via}` : ''}`} />
        <Fact label="When" value={evidence.at ? formatDateTime(evidence.at) : '—'} />
        <Fact label="Provenance" value={[evidence.provider, evidence.method, evidence.confidence && `${evidence.confidence} confidence`].filter(Boolean).join(' · ') || '—'} />
        {evidence.observed !== null && evidence.observed !== undefined && evidence.observed !== '' && <Fact label="Observed" value={String(evidence.observed)} />}
        {evidence.expiresAt && (
          <Fact label="Freshness" value={isExpired(evidence.expiresAt) ? `Expired ${formatDateTime(evidence.expiresAt)}; reverify` : `Fresh until ${formatDateTime(evidence.expiresAt)}`} />
        )}
        {evidence.configVersion ? <Fact label="Model version" value={`v${evidence.configVersion}`} /> : null}
      </Box>
      {more.length > 0 && (
        <Box>
          <Typography variant="caption" color="text.secondary">More sources</Typography>
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>{more.map((s) => <li key={s}><Link href={s} target="_blank" rel="noreferrer">{s}</Link></li>)}</Box>
        </Box>
      )}
      {evidence.notes && <Fact label="Notes" value={evidence.notes} />}
    </Stack>
  );
}

function DiagnosticList({ title, hint, rows }: Readonly<{ title: string; hint: string; rows: Diagnostic[] }>) {
  return (
    <Box>
      <Typography variant="subtitle2">{title}</Typography>
      <Typography variant="caption" color="text.secondary">{hint}</Typography>
      {rows.length === 0 ? (
        <Typography variant="body2" color="text.secondary">None.</Typography>
      ) : (
        <Box component="ul" sx={{ m: 0, pl: 2.5 }} aria-label={title}>
          {rows.map((d, i) => (
            <Typography component="li" variant="body2" key={`${d.code}-${d.item}-${i}`}>
              <strong>{DIAGNOSTICS[d.code] ?? d.code}</strong>{d.item ? ` (${d.item})` : ''}: {d.message}
            </Typography>
          ))}
        </Box>
      )}
    </Box>
  );
}

function Breakdown({ items, onRecord }: Readonly<{ items: ItemRow[]; onRecord: (item: ItemRow) => void }>) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [shown, setShown] = useState<string | null>(null);
  const groups: Array<{ name: string; rows: ItemRow[] }> = [];
  for (const it of items) {
    const g = groups.find((x) => x.name === it.criterion);
    if (g) g.rows.push(it);
    else groups.push({ name: it.criterion, rows: [it] });
  }
  return (
    <ScrollBox label="Score breakdown">
      <Table size="small" aria-label="Score breakdown">
        <TableHead>
          <TableRow><TableCell /><TableCell>Criterion</TableCell><TableCell align="right">Max</TableCell><TableCell align="right">Earned</TableCell><TableCell>Status</TableCell></TableRow>
        </TableHead>
        <TableBody>
          {groups.map((g) => {
            const max = g.rows.reduce((t, r) => t + r.points, 0);
            const earned = g.rows.reduce((t, r) => t + r.earned, 0);
            const statuses = new Set(g.rows.map((r) => r.status));
            const status = statuses.size === 1 ? [...statuses][0]! : statuses.has('verified') ? 'partial' : statuses.has('pending') ? 'pending' : 'failed';
            const isOpen = open[g.name] ?? false;
            return (
              <Fragment key={g.name}>
                <TableRow>
                  <TableCell padding="checkbox">
                    <IconButton size="small" aria-label={`${isOpen ? 'Hide' : 'Show'} the items of ${g.name}`} aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [g.name]: !isOpen }))}>
                      {isOpen ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
                    </IconButton>
                  </TableCell>
                  <TableCell>{g.name}{g.rows.some((r) => r.mandatory) ? ' · required' : ''}</TableCell>
                  <TableCell align="right">{max}</TableCell>
                  <TableCell align="right">{earned}</TableCell>
                  <TableCell><StatusChip label={statusOf(status).label} tone={statusOf(status).tone} /></TableCell>
                </TableRow>
                <TableRow>
                  <TableCell colSpan={5} sx={{ py: 0, borderBottom: isOpen ? undefined : 'none' }}>
                    <Collapse in={isOpen} unmountOnExit>
                      <Stack spacing={1} sx={{ py: 1 }}>
                        {g.rows.map((r) => (
                          <Box key={r.key} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1 }}>
                            <Stack direction="row" sx={{ gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
                              <Typography variant="body2" sx={{ fontWeight: 600, flex: 1, minWidth: 160 }}>{r.name}{r.mandatory ? ' (required)' : ''}</Typography>
                              <Typography variant="body2">{r.earned} / {r.points} points</Typography>
                              <StatusChip label={statusOf(r.status).label} tone={statusOf(r.status).tone} />
                              {r.evidence?.conflict && <StatusChip label="Conflict" tone="warn" />}
                              <Button size="small" color="inherit" onClick={() => setShown(shown === r.key ? null : r.key)}>{shown === r.key ? 'Hide evidence' : 'Evidence'}</Button>
                              <Button size="small" variant="outlined" color="inherit" onClick={() => onRecord(r)}>Record evidence</Button>
                            </Stack>
                            <Typography variant="caption" color="text.secondary">
                              {checkLabel(r.autoCheck)}{r.threshold !== null ? ` · threshold ${r.threshold}` : ''}{r.guidance ? ` · ${r.guidance}` : ''}
                            </Typography>
                            {shown === r.key && <Box sx={{ mt: 1 }}><EvidencePanel evidence={r.evidence} /></Box>}
                          </Box>
                        ))}
                      </Stack>
                    </Collapse>
                  </TableCell>
                </TableRow>
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </ScrollBox>
  );
}

function History({ events }: Readonly<{ events: QualityEvent[] }>) {
  if (events.length === 0) return <Typography variant="body2" color="text.secondary">No score events yet.</Typography>;
  return (
    <ScrollBox label="Score history">
      <Table size="small" aria-label="Score history">
        <TableHead>
          <TableRow><TableCell>When</TableCell><TableCell>What</TableCell><TableCell>Score</TableCell><TableCell>Qualification</TableCell><TableCell>By</TableCell></TableRow>
        </TableHead>
        <TableBody>
          {events.map((e) => (
            <TableRow key={e.id}>
              <TableCell>{e.at ? formatDateTime(e.at) : '—'}</TableCell>
              <TableCell>{e.kind === 'evidence' ? `Evidence: ${(e.items ?? []).join(', ')}` : TRIGGERS[e.trigger ?? ''] ?? e.trigger ?? e.kind}</TableCell>
              <TableCell>{e.kind === 'score' ? `${e.scoreBefore ?? '—'} → ${e.scoreAfter ?? '—'} (${signed(e.delta)})` : ''}</TableCell>
              <TableCell>{e.qualification ? QUALIFICATION[e.qualification]?.label ?? e.qualification : ''}</TableCell>
              <TableCell>{e.by} · {VIA[e.via] ?? e.via}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ScrollBox>
  );
}

export function LeadQualityTab({ org, leadId }: Readonly<{ org: string; leadId: string }>) {
  const details = useApi<LeadQuality>(qualityPath(org, leadId));
  const history = useApi<{ events: QualityEvent[] }>(historyPath(org, leadId, HISTORY_LIMIT));
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [recording, setRecording] = useState<ItemRow | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const reload = () => { details.reload(); history.reload(); };
  const { job } = useJob(jobId, { org, onDone: (j) => { setJobId(null); reload(); notifySuccess(j.status === 'completed' ? 'Verification finished.' : `Verification ${j.status}.`); } });

  if (details.loading && !details.data) return <Loading />;
  if (details.error && !details.data) return <Problem error={details.error} retry={details.reload} />;
  const d = details.data!;
  const s = d.scored ? d.result : d.current;
  const q = QUALIFICATION[s.qualification];
  const blocking = s.gates.filter((g) => g.state !== 'passed');

  const act = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    setFailure(null);
    try {
      await fn();
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const recalc = () => act('recalculate', async () => {
    const r = await recalculate(org, leadId);
    setSkipped(r.skipped);
    notifySuccess(`Score recalculated: ${r.before ?? '—'} → ${r.score.score}.`);
    reload();
  });
  const verify = (deep: boolean) => act(deep ? 'deep' : 'reverify', async () => {
    const started = await reverify(org, leadId, deep);
    if (started.jobId) {
      setJobId(started.jobId);
      notifySuccess(deep ? 'Deep verification started.' : 'Reverification started.');
    }
  });
  const running = Boolean(jobId) || busy !== null;

  return (
    <Stack spacing={2}>
      {!d.scored && <Alert severity="info">This lead has not been scored yet. Recalculate to score it.</Alert>}
      {d.stale && <Alert severity="warning">The scoring model changed since this lead was scored (version {d.scoredVersion} then, version {d.publishedVersion} now). Recalculate to bring it up to date.</Alert>}
      {skipped.length > 0 && (
        <Alert severity="warning" onClose={() => setSkipped([])}>
          Some checks were skipped:
          <Box component="ul" sx={{ m: 0, pl: 2.5 }}>{skipped.map((x) => <li key={x}>{x}</li>)}</Box>
        </Alert>
      )}
      {failure && <Alert severity="error" onClose={() => setFailure(null)}>{failure}</Alert>}
      {job && <Alert severity="info" role="status">{job.label}: {job.status}{job.percent !== null ? ` (${Math.round(job.percent * 100)}%)` : ''}</Alert>}

      <Card
        title="Quality Score"
        action={
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            <Button size="small" variant="contained" color="inherit" disabled={running} onClick={() => void recalc()}>{busy === 'recalculate' ? 'Recalculating…' : 'Recalculate'}</Button>
            <Button size="small" variant="outlined" color="inherit" disabled={running} onClick={() => void verify(false)}>Reverify</Button>
            <Button size="small" variant="outlined" color="inherit" disabled={running} onClick={() => void verify(true)}>Deep verification</Button>
            <Button size="small" color="inherit" onClick={() => setPreviewing(true)}>Preview changes</Button>
          </Stack>
        }
      >
        <Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: 2, alignItems: { sm: 'center' } }}>
          <ScoreRing score={d.scored ? s.score : null} size={96} label="Quality score" />
          <Stack spacing={1} sx={{ flex: 1, minWidth: 0 }}>
            <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
              <Typography variant="h5" component="p">{d.scored ? `${s.score}/${s.maxScore}` : 'Not scored'}</Typography>
              {s.classificationLabel && <StatusChip label={s.classificationLabel} tone={s.tone === 'success' ? 'good' : s.tone === 'warning' ? 'warn' : 'bad'} />}
              {q && <StatusChip label={q.label} tone={q.tone} />}
              <Typography variant="body2" color="text.secondary">{VERIFICATION[s.verification] ?? s.verification}</Typography>
            </Stack>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, minmax(0, 1fr))' }, gap: 1 }}>
              <Fact label="Items verified / not met / pending" value={`${s.verifiedItems} / ${s.failedItems} / ${s.pendingItems}`} />
              <Fact label="Potential score" value={s.potentialScore} />
              <Fact label="Qualifies at" value={s.minQualificationScore === null ? 'Gates only' : s.minQualificationScore} />
              <Fact label="Completeness" value={`${d.completenessPct}%`} />
              <Fact label="Scored" value={d.scoredAt ? `${formatDateTime(d.scoredAt)} · v${d.scoredVersion ?? '—'}` : '—'} />
              <Fact label="Outside checks" value={d.intelCheckedAt ? formatDateTime(d.intelCheckedAt) : 'Not run yet'} />
              <Fact label="Origin" value={ORIGINS[d.origin] ?? d.origin} />
            </Box>
          </Stack>
        </Stack>
      </Card>

      <Card title="Mandatory gates">
        {s.gates.length === 0 ? (
          <Typography variant="body2" color="text.secondary">This model has no required items.</Typography>
        ) : (
          <Stack spacing={0.5} component="ul" aria-label="Gates" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {s.gates.map((g) => (
              <Stack component="li" key={g.key} direction="row" sx={{ gap: 1, alignItems: 'center' }}>
                <StatusChip label={statusOf(g.state).label} tone={statusOf(g.state).tone} />
                <Typography variant="body2">{g.name}</Typography>
                {g.state === 'failed' && <Typography variant="caption" color="error">Blocks qualification</Typography>}
                {g.state === 'pending' && <Typography variant="caption" color="text.secondary">Must be verified to qualify</Typography>}
              </Stack>
            ))}
          </Stack>
        )}
        {blocking.length === 0 && s.gates.length > 0 && <Typography variant="caption" color="text.secondary">Every gate passed.</Typography>}
      </Card>

      <Card title="Breakdown"><Breakdown items={d.items} onRecord={setRecording} /></Card>

      <Card title="Diagnostics">
        <Stack spacing={1.5}>
          <DiagnosticList title="API trouble" hint="Provider errors. Never counted against the lead." rows={d.diagnostics.api} />
          <DiagnosticList title="Evidence" hint="Why an item could not be decided, or disagrees with a decision." rows={d.diagnostics.evidence} />
        </Stack>
      </Card>

      {d.findings.length > 0 && (
        <Card title="Findings">
          <Stack spacing={1} aria-label="Findings">
            {d.findings.map((f, i) => (
              <Box key={`${f.kind}-${i}`}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{f.kind === 'maps-listing' ? 'Maps listing' : f.kind === 'social-profile' ? 'Social profile' : f.kind}: {f.label || '—'}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {[f.detail, f.rating != null && `rating ${f.rating}`, f.reviews != null && `${f.reviews} reviews`, f.followers != null && `${f.followers} followers`, f.lastPostAt && `last post ${formatDateTime(f.lastPostAt)}`].filter(Boolean).join(' · ')}
                </Typography>
                {f.url && <> · <Link variant="caption" href={f.url} target="_blank" rel="noreferrer">Open</Link></>}
              </Box>
            ))}
          </Stack>
        </Card>
      )}

      <Card title="History">
        {history.error && !history.data ? <Problem error={history.error} retry={history.reload} /> : <History events={history.data?.events ?? []} />}
      </Card>

      {recording && (
        <EvidenceDialog
          org={org}
          leadId={leadId}
          item={recording}
          onClose={() => setRecording(null)}
          onSaved={(r) => { notifySuccess(`Evidence saved. Score ${r.score.score}.`); reload(); }}
        />
      )}
      {previewing && <PreviewDialog org={org} leadId={leadId} hasDraft onClose={() => setPreviewing(false)} />}
    </Stack>
  );
}
