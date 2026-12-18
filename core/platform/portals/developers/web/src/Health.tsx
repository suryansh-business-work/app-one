/**
 * Health: is everything connected and working? Each way in and out with its last call, the deliveries that wait, checks
 * of the setup with what to do, and every read-only endpoint run from the server.
 */
import { Card, Empty, errorMessage, formatValue, KeyValues, Loading, Problem, ScrollBox, SectionHeader, sectionPath, Stat, useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { healthPath, runChecks, testEveryEndpoint, type Backlog, type EndpointTests, type HealthCard, type HealthPage, type SetupChecks } from './api.ts';
import { ReadOnly, State, useManager, when } from './common.tsx';

const count = (n: number) => formatValue(n, 'number');

export function BacklogStats({ backlog }: Readonly<{ backlog: Backlog }>) {
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }}>
      <Stat label="Waiting to go out" value={count(backlog.pending)} />
      <Stat label="Tried again later" value={count(backlog.retrying)} />
      <Stat label="Given up" value={count(backlog.dead)} hint="Send them again from Webhook deliveries" />
      <Stat label="Arrived in 24 hours" value={count(backlog.delivered24h)} />
    </Box>
  );
}

function HealthCards({ title, cards, empty }: Readonly<{ title: string; cards: HealthCard[]; empty: string }>) {
  return (
    <Stack spacing={1} component="section" aria-label={title}>
      <Typography variant="h2" component="h2">{title}</Typography>
      {cards.length === 0 && <Empty>{empty}</Empty>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' }, gap: 1.5 }}>
        {cards.map((c) => (
          <Card key={c.id} title={c.name} action={<State value={c.state} />}>
            <Stack spacing={1}>
              <KeyValues
                items={[
                  ['Last call', when(c.lastAt)],
                  ...(c.calls24h === undefined ? [] : [['In 24 hours', `${count(c.calls24h)} calls, ${count(c.failed24h ?? 0)} failed`] as [string, ReactNode]]),
                ]}
              />
              {c.error && <Typography variant="body2" color="error">{c.error}</Typography>}
            </Stack>
          </Card>
        ))}
      </Box>
    </Stack>
  );
}

/** A button that runs something on the server and shows its result below. */
function Runner<T>({ title, about, label, busyLabel, run, children }: Readonly<{ title: string; about: string; label: string; busyLabel: string; run: () => Promise<T>; children: (result: T) => ReactNode }>) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<T | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const start = async () => {
    setBusy(true);
    setProblem(null);
    try {
      setResult(await run());
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={title} action={<Button variant="outlined" color="inherit" disabled={busy} onClick={() => void start()}>{busy ? busyLabel : label}</Button>}>
      <Stack spacing={1.5}>
        <Typography variant="body2" color="text.secondary">{about}</Typography>
        {problem && <Alert severity="error">{problem}</Alert>}
        {result && children(result)}
      </Stack>
    </Card>
  );
}

function Checks({ result }: Readonly<{ result: SetupChecks }>) {
  const { org } = usePortal();
  const fine = result.fail + result.warn === 0;
  return (
    <>
      <Alert severity={fine ? 'success' : result.fail > 0 ? 'error' : 'warning'}>
        {fine ? `All ${result.pass} checks are fine.` : `${result.fail} to fix, ${result.warn} to look at, ${result.pass} fine.`}
      </Alert>
      <ScrollBox label="Setup checks">
        <Table size="small" aria-label="Setup checks">
          <TableHead><TableRow><TableCell>What</TableCell><TableCell>Result</TableCell><TableCell>Why</TableCell><TableCell /></TableRow></TableHead>
          <TableBody>
            {result.checks.map((c) => (
              <TableRow key={`${c.group} ${c.name}`}>
                <TableCell>{`${c.group}: ${c.name}`}</TableCell>
                <TableCell><State value={c.result} /></TableCell>
                <TableCell>{c.detail}</TableCell>
                <TableCell>{c.result !== 'pass' && <Button size="small" color="inherit" component={Link} to={sectionPath(org.slug, c.section)}>Open</Button>}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollBox>
    </>
  );
}

function Tests({ result }: Readonly<{ result: EndpointTests }>) {
  return (
    <>
      <Alert severity={result.failed === 0 ? 'success' : 'error'}>{result.failed === 0 ? `All ${result.passed} calls work.` : `${result.failed} of ${result.passed + result.failed} calls failed.`}</Alert>
      <ScrollBox label="Endpoint tests">
        <Table size="small" aria-label="Endpoint tests">
          <TableHead><TableRow><TableCell>Call</TableCell><TableCell>Result</TableCell><TableCell align="right">Time</TableCell><TableCell>Correlation id</TableCell></TableRow></TableHead>
          <TableBody>
            {result.items.map((t) => (
              <TableRow key={t.id}>
                <TableCell>
                  <Typography variant="body2">{t.title}</Typography>
                  <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{`${t.method} ${t.path}`}</Typography>
                </TableCell>
                <TableCell>
                  <State value={t.ok ? 'pass' : 'fail'} />
                  {t.error && <Typography variant="caption" color="error" component="div">{t.error}</Typography>}
                </TableCell>
                <TableCell align="right">{`${count(t.ms)} ms`}</TableCell>
                <TableCell sx={{ fontFamily: 'monospace' }}>{t.correlationId}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollBox>
    </>
  );
}

export function Health({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const { data, error, loading, reload } = useApi<HealthPage>(healthPath(org.slug));
  return (
    <Stack spacing={3}>
      <SectionHeader
        title={title}
        description="Is everything connected and working? What came in and went out, and checks of your setup."
        actions={<Button color="inherit" disabled={loading} onClick={reload}>Refresh</Button>}
      />
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data && (
        <>
          <BacklogStats backlog={data.backlog} />
          <HealthCards title="Ways in and out" cards={data.channels} empty="Nothing to show yet." />
        </>
      )}
      {manager ? (
        <>
          <Runner<SetupChecks> title="Setup checks" about="Goes through keys, clients, webhooks and events, and says what to put right." label="Check the setup" busyLabel="Checking…" run={() => runChecks(org.slug)}>
            {(result) => <Checks result={result} />}
          </Runner>
          <Runner<EndpointTests> title="Endpoint tests" about="Runs every call of the key API that changes nothing, without a key. Each one is written to the integration logs." label="Run all tests" busyLabel="Running…" run={() => testEveryEndpoint(org.slug)}>
            {(result) => <Tests result={result} />}
          </Runner>
        </>
      ) : <ReadOnly what="check the setup and run tests" />}
      {data && (
        <>
          <HealthCards title="API clients" cards={data.clients} empty="No API clients yet." />
          <HealthCards title="Webhooks" cards={data.webhooks} empty="No webhooks yet." />
        </>
      )}
    </Stack>
  );
}
