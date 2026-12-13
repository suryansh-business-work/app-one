/**
 * Operations: runtime health (errors, crashes and warnings over a window, next to the releases that shipped), package
 * updates graded against the newest versions, and which environment keys each service has set.
 */
import { Card, formatDateTime, SectionHeader, Stat, StatusChip, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { environmentsPath, packagesPath, refreshPackages, runtimePath, str, type EnvMatrix, type PackageReport, type Runtime } from './api.ts';
import { EmbeddedModule, Empty, Loading, message, Problem, Status } from './common.tsx';
import { ENVIRONMENT_LABELS } from './schemas.ts';

export const WINDOWS: Array<[number, string]> = [[1, 'Last hour'], [6, 'Last 6 hours'], [24, 'Last 24 hours'], [72, 'Last 3 days'], [168, 'Last 7 days'], [720, 'Last 30 days']];

/** Errors per hour (or day) as bars, tallest scaled to the box; crashes darker on top. */
function Trend({ trend }: Readonly<{ trend: Runtime['trend'] }>) {
  const max = Math.max(1, ...trend.points.map((p) => p.errors + p.warnings));
  return (
    <Box role="img" aria-label={`Errors per ${trend.bucket}`} sx={{ display: 'flex', alignItems: 'flex-end', gap: '2px', height: 120 }}>
      {trend.points.map((p) => (
        <Tooltip key={p.at} title={`${formatDateTime(p.at)}: ${p.errors} errors, ${p.crashes} crashes, ${p.warnings} warnings`}>
          <Box sx={{ flex: 1, minWidth: 2, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%' }}>
            <Box sx={{ height: `${(p.warnings / max) * 100}%`, bgcolor: 'warning.light' }} />
            <Box sx={{ height: `${((p.errors - p.crashes) / max) * 100}%`, bgcolor: 'error.light' }} />
            <Box sx={{ height: `${(p.crashes / max) * 100}%`, bgcolor: 'error.dark' }} />
          </Box>
        </Tooltip>
      ))}
    </Box>
  );
}

export function RuntimeHealth({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [hours, setHours] = useState(24);
  const data = useApi<Runtime>(runtimePath(org.slug, hours));
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const r = data.data!;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="What the apps reported while people used them. A spike right after a release is the first place to look."
        actions={
          <TextField select label="Window" value={hours} onChange={(e) => setHours(Number(e.target.value))} size="small" sx={{ minWidth: 180 }}>
            {WINDOWS.map(([h, label]) => <MenuItem key={h} value={h}>{label}</MenuItem>)}
          </TextField>
        }
      />
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }}>
        <Stat label="Errors" value={r.totals.errors} />
        <Stat label="Crashes" value={r.totals.crashes} />
        <Stat label="Warnings" value={r.totals.warnings} />
        <Stat label="Reports" value={r.totals.events} />
      </Box>
      <Card title={r.trend.bucket === 'hour' ? 'Per hour' : 'Per day'}>
        {r.totals.events === 0 ? <Empty>Nothing reported in this window.</Empty> : <Trend trend={r.trend} />}
        {r.deployments.length > 0 && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 1 }}>
            Released in this window: {r.deployments.map((d) => `${d.release ?? '?'} (${d.environment ?? '?'}, ${d.date})`).join(' · ')}
          </Typography>
        )}
      </Card>
      <Card title="By app">
        {r.apps.length === 0 ? <Empty>No app reported anything.</Empty> : (
          <Table size="small" aria-label="By app">
            <TableHead>
              <TableRow>
                <TableCell>App</TableCell>
                <TableCell align="right">Crashes</TableCell>
                <TableCell align="right">Errors</TableCell>
                <TableCell align="right">Warnings</TableCell>
                <TableCell>Last report</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {r.apps.map((a) => (
                <TableRow key={a.app}>
                  <TableCell>{a.app}</TableCell>
                  <TableCell align="right">{a.crashes}</TableCell>
                  <TableCell align="right">{a.errors}</TableCell>
                  <TableCell align="right">{a.warnings}</TableCell>
                  <TableCell>{formatDateTime(a.lastAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
        <Failures title="Failing routes" rows={r.routes.map((x) => ({ name: x.page, ...x }))} />
        <Failures title="Failing operations" rows={r.operations.map((x) => ({ name: x.operation, ...x }))} />
      </Box>
      <EmbeddedModule module="runtime-errors" title="All reports" />
    </Stack>
  );
}

function Failures({ title, rows }: Readonly<{ title: string; rows: Array<{ name: string; failures: number; lastMessage: string }> }>) {
  return (
    <Card title={title}>
      {rows.length === 0 ? <Empty>None.</Empty> : (
        <Table size="small" aria-label={title}>
          <TableBody>
            {rows.map((x) => (
              <TableRow key={x.name}>
                <TableCell sx={{ fontFamily: 'monospace' }}>{x.name}<Typography variant="caption" color="text.secondary" component="div">{x.lastMessage}</Typography></TableCell>
                <TableCell align="right">{x.failures}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}

export function PackageUpdates({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const data = useApi<PackageReport>(packagesPath(org.slug));
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const r = data.data!;
  const count = (k: string) => r.counts[k] ?? 0;
  const outdated = r.items.filter((i) => ['major', 'minor', 'patch'].includes(i.grade));
  const stale = r.items.filter((i) => i.stale).length;
  const refresh = async () => {
    try {
      const x = await refreshPackages(org.slug);
      setNotice({ tone: 'success', text: `Checked ${x.checked} packages; ${x.changed} changed grade.` });
    } catch (e) {
      setNotice({ tone: 'error', text: message(e) });
    }
    data.reload();
  };
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="A declared range that already installs the newest version is up to date, whatever floor it names. Internal packages are never graded."
        actions={<Button variant="outlined" color="inherit" onClick={() => void refresh()}>Grade again</Button>}
      />
      {notice && <Alert severity={notice.tone} onClose={() => setNotice(null)}>{notice.text}</Alert>}
      {stale > 0 && <Alert severity="info">{stale} {stale === 1 ? 'package has' : 'packages have'} a stored grade that no longer matches: grade again to save the new ones.</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }}>
        <Stat label="Major behind" value={count('major')} />
        <Stat label="Minor behind" value={count('minor')} />
        <Stat label="Patch behind" value={count('patch')} />
        <Stat label="Up to date" value={count('up-to-date')} />
      </Box>
      <Card title="By project">
        {r.projects.length === 0 ? <Empty>No packages recorded yet.</Empty> : (
          <Table size="small" aria-label="By project">
            <TableBody>
              {r.projects.map((p) => (
                <TableRow key={p.project}>
                  <TableCell>{p.project}</TableCell>
                  <TableCell>{p.total} packages</TableCell>
                  <TableCell>{p.outdated} behind{p.major > 0 && <> <StatusChip label={`${p.major} major`} tone="bad" /></>}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      <Card title="Behind">
        {outdated.length === 0 ? <Empty>Everything is up to date.</Empty> : (
          <Table size="small" aria-label="Behind">
            <TableHead>
              <TableRow>
                <TableCell>Package</TableCell>
                <TableCell>Project</TableCell>
                <TableCell>Declared</TableCell>
                <TableCell>Latest</TableCell>
                <TableCell>Update</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {outdated.map((i) => (
                <TableRow key={i.id}>
                  <TableCell sx={{ fontFamily: 'monospace' }}>{str(i.values.package)}</TableCell>
                  <TableCell>{str(i.values.project)}</TableCell>
                  <TableCell sx={{ fontFamily: 'monospace' }}>{str(i.values.range)}</TableCell>
                  <TableCell sx={{ fontFamily: 'monospace' }}>{str(i.values.latest)}</TableCell>
                  <TableCell><Status value={i.grade} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      <EmbeddedModule module="package-updates" title="All packages" />
    </Stack>
  );
}

/** Keys by service, one column per environment: set, missing, or not used there. Values are never shown. */
export function Environments({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const data = useApi<EnvMatrix>(environmentsPath(org.slug));
  if (data.loading && !data.data) return <Loading />;
  if (data.error && !data.data) return <Problem error={data.error} retry={data.reload} />;
  const m = data.data!;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Which configuration keys each service reads, listed by name. Secret values stay on the servers and never appear here." />
      {m.missing > 0 && <Alert severity="warning">{m.missing === 1 ? '1 required key has' : `${m.missing} required keys have`} no value set.</Alert>}
      <Card>
        {m.rows.length === 0 ? <Empty>No keys recorded yet.</Empty> : (
          <Table size="small" aria-label="Environment keys">
            <TableHead>
              <TableRow>
                <TableCell>Service</TableCell>
                <TableCell>Key</TableCell>
                {m.environments.map((e) => <TableCell key={e}>{ENVIRONMENT_LABELS[e] ?? e}</TableCell>)}
              </TableRow>
            </TableHead>
            <TableBody>
              {m.rows.map((row) => (
                <TableRow key={`${row.service}/${row.name}`}>
                  <TableCell>{row.service}</TableCell>
                  <TableCell sx={{ fontFamily: 'monospace' }}>{row.name}</TableCell>
                  {m.environments.map((e) => {
                    const c = row.cells[e];
                    return (
                      <TableCell key={e}>
                        {!c ? '—' : c.present ? <StatusChip label="Set" tone="good" /> : <StatusChip label={c.required ? 'Missing' : 'Not set'} tone={c.required ? 'bad' : 'neutral'} />}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
      <EmbeddedModule module="env-keys" title="All keys" />
    </Stack>
  );
}
