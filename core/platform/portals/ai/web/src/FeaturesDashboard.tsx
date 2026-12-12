import { Card, FormDialog, KeyValues, SectionHeader, Stat, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Switch from '@mui/material/Switch';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { featurePath, featuresPath, switchFeature, type FeatureDetail as Detail, type FeatureRow, type FeaturesDashboard as Dash } from './api.ts';
import { AdminsOnly, AREAS, Columns, count, DailyBars, Empty, Figures, GroupTable, Loading, ms, Problem, RangePicker, RunChip, usd, useIsAdmin, when } from './common.tsx';

/** Switching a feature on or off, with what it means for people. */
function SwitchDialog({ feature, onDone, onClose }: Readonly<{ feature: FeatureRow; onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const off = feature.enabled;
  return (
    <FormDialog
      title={off ? `Switch off ${feature.name}?` : `Switch on ${feature.name}?`}
      description={off
        ? 'Every call of this feature is refused before it reaches a model, and is logged as stopped. You can switch it on again at any time.'
        : 'Calls of this feature reach the model again and cost money again.'}
      submitLabel={off ? 'Switch off' : 'Switch on'}
      busyLabel={off ? 'Switching off…' : 'Switching on…'}
      danger={off}
      onClose={onClose}
      onSubmit={async () => {
        await switchFeature(org.slug, feature.id, !off);
        onDone();
      }}
    >
      {off && feature.whenOff && <Alert severity="info">{`While it is off: ${feature.whenOff}`}</Alert>}
    </FormDialog>
  );
}

/** One feature: what it does, its prompts, usage per day and per model, and its latest calls. */
export function FeatureDetail({ id, days, onBack, onSwitch }: Readonly<{ id: string; days: number; onBack: () => void; onSwitch: (f: FeatureRow) => void }>) {
  const { org } = usePortal();
  const { data, error, reload } = useApi<Detail>(featurePath(org.slug, id, days));
  if (error) return <Problem error={error} retry={reload} />;
  if (!data) return <Loading />;
  const f = data.feature;
  return (
    <Stack spacing={1.5}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Button size="small" color="inherit" onClick={onBack}>Back to all features</Button>
        <Typography variant="h2" component="h2" sx={{ flexGrow: 1 }}>{f.name}</Typography>
        <StatusChip label={f.enabled ? 'On' : 'Off'} tone={f.enabled ? 'good' : 'bad'} />
        <Button size="small" variant="outlined" color={f.enabled ? 'error' : 'inherit'} onClick={() => onSwitch(f)}>{f.enabled ? 'Switch off' : 'Switch on'}</Button>
      </Stack>
      <Card>
        <KeyValues
          items={[
            ['Key', f.key],
            ['Area', AREAS[f.area] ?? f.area],
            ['Model', f.model],
            ['Last switched', f.switchedBy ? `${f.switchedBy} · ${when(f.switchedAt)}` : null],
            ['What it does', f.description],
            ['When switched off', f.whenOff],
            ['Prompts', f.prompts.length ? f.prompts.map((p) => `${p.title || 'Missing prompt'} (${p.role || '—'}${p.edited ? ', edited' : ''})`).join(' · ') : null],
          ]}
        />
      </Card>
      <Figures>
        <Stat label="Calls" value={count(f.calls)} />
        <Stat label="Failed" value={count(f.failedCalls)} />
        <Stat label="Stopped" value={count(f.skippedCalls)} />
        <Stat label="Tokens" value={count(f.totalTokens)} />
        <Stat label="Cost" value={usd(f.costUsd)} />
        <Stat label="Average time" value={ms(f.avgDurationMs)} />
      </Figures>
      <Card title="Cost per day"><DailyBars days={data.daily} /></Card>
      <Columns>
        <Card title="By model"><GroupTable rows={data.byModel} label="Feature calls by model" first="Model" /></Card>
        <Card title="Latest calls">
          {data.recent.length === 0 ? <Empty>No calls in this period.</Empty> : (
            <Box sx={{ overflowX: 'auto' }}>
              <Table size="small" aria-label="Latest calls">
                <TableHead><TableRow><TableCell>When</TableCell><TableCell>Result</TableCell><TableCell>Person</TableCell><TableCell align="right">Cost</TableCell></TableRow></TableHead>
                <TableBody>
                  {data.recent.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell>{when(c.at)}</TableCell>
                      <TableCell title={c.error}><RunChip status={c.status === 'success' ? 'completed' : c.status === 'skipped' ? 'cancelled' : 'failed'} /></TableCell>
                      <TableCell>{c.person || '—'}</TableCell>
                      <TableCell align="right">{usd(c.costUsd)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          )}
        </Card>
      </Columns>
    </Stack>
  );
}

/** Every AI feature with its switch and what it used over the range, totals and areas on top. */
export function FeaturesDashboard({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const [days, setDays] = useState(30);
  const [open, setOpen] = useState<string | null>(null);
  const [switching, setSwitching] = useState<FeatureRow | null>(null);
  const [tick, setTick] = useState(0);
  const { data, error, reload } = useApi<Dash>(admin ? `${featuresPath(org.slug, days)}&t=${tick}` : null);

  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Every place the organization uses AI: switch features off, and see what each one costs." actions={admin && <RangePicker value={days} onChange={setDays} />} />
      {!admin ? <AdminsOnly what="AI features" /> : error ? <Problem error={error} retry={reload} /> : !data ? <Loading /> : open ? (
        <FeatureDetail key={`${open}-${tick}`} id={open} days={days} onBack={() => setOpen(null)} onSwitch={setSwitching} />
      ) : (
        <>
          <Figures>
            <Stat label="Features" value={count(data.totals.featuresTotal)} hint={`${data.totals.featuresEnabled} on, ${data.totals.featuresUsed} used`} />
            <Stat label="Calls" value={count(data.totals.calls)} />
            <Stat label="Failed" value={count(data.totals.failedCalls)} />
            <Stat label="Stopped" value={count(data.totals.skippedCalls)} />
            <Stat label="Tokens" value={count(data.totals.totalTokens)} />
            <Stat label="Cost" value={usd(data.totals.costUsd)} hint={data.totals.unpricedCalls ? `${data.totals.unpricedCalls} calls have no price` : undefined} />
            <Stat label="Average time" value={ms(data.totals.avgDurationMs)} />
          </Figures>
          <Card title="Cost per day"><DailyBars days={data.daily} /></Card>
          <Card title="By area">
            {data.areas.length === 0 ? <Empty>No features yet.</Empty> : (
              <Table size="small" aria-label="Features by area">
                <TableHead><TableRow><TableCell>Area</TableCell><TableCell align="right">Features</TableCell><TableCell align="right">On</TableCell><TableCell align="right">Calls</TableCell><TableCell align="right">Cost</TableCell></TableRow></TableHead>
                <TableBody>
                  {data.areas.map((a) => (
                    <TableRow key={a.area}>
                      <TableCell>{AREAS[a.area] ?? a.area}</TableCell>
                      <TableCell align="right">{a.features}</TableCell>
                      <TableCell align="right">{a.enabled}</TableCell>
                      <TableCell align="right">{count(a.calls)}</TableCell>
                      <TableCell align="right">{usd(a.costUsd)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
          <Card title="Features">
            {data.features.length === 0 ? <Empty>No AI features yet. Add them under AI features › Features.</Empty> : (
              <Box sx={{ overflowX: 'auto' }}>
                <Table size="small" aria-label="Features">
                  <TableHead>
                    <TableRow>
                      <TableCell>Feature</TableCell><TableCell>Area</TableCell><TableCell>Model</TableCell>
                      <TableCell align="right">Calls</TableCell><TableCell align="right">Cost</TableCell><TableCell>On</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {data.features.map((f) => (
                      <TableRow key={f.id} hover>
                        <TableCell>
                          <Button size="small" color="inherit" onClick={() => setOpen(f.id)} sx={{ textTransform: 'none', fontWeight: 600, p: 0 }}>{f.name}</Button>
                          <Typography variant="caption" color="text.secondary" component="div">{f.key}</Typography>
                        </TableCell>
                        <TableCell>{AREAS[f.area] ?? f.area}</TableCell>
                        <TableCell>{f.model || '—'}</TableCell>
                        <TableCell align="right">{count(f.calls)}</TableCell>
                        <TableCell align="right">{usd(f.costUsd)}</TableCell>
                        <TableCell>
                          <Switch size="small" checked={f.enabled} onChange={() => setSwitching(f)} slotProps={{ input: { 'aria-label': `${f.name} on` } }} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            )}
          </Card>
        </>
      )}
      {switching && (
        <SwitchDialog
          feature={switching}
          onClose={() => setSwitching(null)}
          onDone={() => { setSwitching(null); setTick((t) => t + 1); }}
        />
      )}
    </Stack>
  );
}
