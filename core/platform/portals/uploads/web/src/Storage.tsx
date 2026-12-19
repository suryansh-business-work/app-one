/** How much is stored: per portal, type, person and how files came, how it grew, and the largest files. */
import {
  Card, errorMessage, fileSize, KeyValues, Loading, notifyError, notifySuccess, PartsChart, Problem, request, ScrollBox, SectionHeader, sectionPath, Stat, TrendChart, useApi,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import LinearProgress from '@mui/material/LinearProgress';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { kindLabel, libraryApi, nameOf, portalName, PRIVATE_FIELDS, sourceLabel, useLibrary, type Part, type Storage as Figures } from './api.ts';
import { FileDrawer } from './FileDrawer.tsx';
import { Select } from './FormBits.tsx';

const RANGES = [{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }, { value: '365', label: 'Last year' }];
const MB = 1024 * 1024;
const files = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'file' : 'files'}`;

/** One row per portal, person or way files came; its name opens the files it counts. */
function Breakdown({ title, head, rows, label, filter }: Readonly<{ title: string; head: string; rows: Part[]; label: (key: string) => string; filter: string }>) {
  const { org } = useLibrary();
  return (
    <Card title={title}>
      <ScrollBox label={title}>
        <Table size="small" aria-label={title}>
          <TableHead><TableRow><TableCell>{head}</TableCell><TableCell align="right">Files</TableCell><TableCell align="right">Space</TableCell></TableRow></TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.key}>
                <TableCell><Link component={RouterLink} to={`${sectionPath(org, 'files')}?${new URLSearchParams({ [filter]: r.key }).toString()}`}>{label(r.key)}</Link></TableCell>
                <TableCell align="right">{r.files.toLocaleString()}</TableCell>
                <TableCell align="right">{fileSize(r.bytes)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollBox>
    </Card>
  );
}

function Space({ data }: Readonly<{ data: Figures }>) {
  const share = Math.min(100, (data.used / data.limit) * 100);
  return (
    <Card title="Space for the library">
      <LinearProgress variant="determinate" value={share} color={share >= 90 ? 'error' : 'primary'} aria-label="Space used" sx={{ height: 8, borderRadius: 4, mb: 1 }} />
      <Typography variant="body2">{fileSize(data.used)} of {fileSize(data.limit)} used, the trash and older versions included.</Typography>
      {share >= 90 && <Alert severity="warning" sx={{ mt: 1 }}>The library is nearly full. Empty the trash, or raise the limit in the upload rules.</Alert>}
    </Card>
  );
}

export function Storage({ title }: Readonly<{ title: string }>) {
  const { org, session, admin } = useLibrary();
  const [days, setDays] = useState('30');
  const [open, setOpen] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const figures = useApi<Figures>(libraryApi(org, `/storage?days=${days}`));
  const data = figures.data;
  const portal = (id: string) => portalName(session, id);
  const sync = async () => {
    setAsking(true);
    try {
      await request(libraryApi(org, '/sync'), { method: 'POST', body: {} });
      notifySuccess('The portals were asked. Their files appear here over the next minutes.');
    } catch (e) {
      notifyError(errorMessage(e));
    } finally {
      setAsking(false);
    }
  };
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="Every file of the organization, and the space it takes."
        actions={(
          <>
            <Select label="Growth over" value={days} onChange={setDays} choices={RANGES} />
            {admin && <Button variant="outlined" color="inherit" disabled={asking} onClick={() => void sync()}>Sync files</Button>}
          </>
        )}
      />
      {figures.error && <Problem error={figures.error} retry={figures.reload} />}
      {figures.loading && !data && <Loading />}
      {data && (
        <>
          {!data.everyone && <Alert severity="info">These figures count the files you may see. Admins see all of them.</Alert>}
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
            <Stat label="All files" value={data.files.toLocaleString()} hint={fileSize(data.bytes)} />
            <Stat label="In the library" value={data.library.files.toLocaleString()} hint={fileSize(data.library.bytes)} />
            <Stat label="In the other portals" value={(data.files - data.library.files).toLocaleString()} hint={fileSize(data.bytes - data.library.bytes)} />
            <Stat label="In the trash" value={data.trash.files.toLocaleString()} hint={fileSize(data.trash.bytes)} />
          </Box>
          {data.limit > 0 && <Space data={data} />}
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { md: '1fr 1fr' } }}>
            <TrendChart title="Space added (MB)" description="Per day, by the day a file came here or was first seen here." labels={data.growth.map((g) => g.day)} series={[{ key: 'mb', label: 'MB', data: data.growth.map((g) => Math.round((g.bytes / MB) * 100) / 100) }]} />
            <TrendChart title="Files added" description="Per day." type="bar" labels={data.growth.map((g) => g.day)} series={[{ key: 'files', label: 'Files', data: data.growth.map((g) => g.files) }]} />
            <PartsChart title="Space per portal" parts={data.portals.map((p) => ({ label: portal(p.key), value: p.bytes }))} format={fileSize} />
            <PartsChart title="Space per type" parts={data.kinds.map((k) => ({ label: kindLabel(k.key), value: k.bytes }))} format={fileSize} />
            <Breakdown title="Portals" head="Portal" rows={data.portals} label={portal} filter="portal" />
            <Breakdown title="Top uploaders" head="Person" rows={data.people} label={(email) => nameOf(data.names, email)} filter="person" />
            <Breakdown title="How files came" head="Way" rows={data.sources} label={sourceLabel} filter="source" />
          </Box>
          <Card title="Largest files">
            {data.largest.length === 0
              ? <Typography variant="body2" color="text.secondary">No files yet.</Typography>
              : (
                <KeyValues
                  columns={1}
                  items={data.largest.map((f, i) => [`${i + 1}. ${fileSize(f.size)}, ${portal(f.portal)}, ${nameOf(data.names, f.owner)}`, <Link key={f.id} component="button" type="button" onClick={() => setOpen(f.id)}>{f.name}</Link>])}
                />
              )}
          </Card>
          <Typography variant="caption" color="text.secondary">{files(data.files)} counted. {PRIVATE_FIELDS}</Typography>
        </>
      )}
      {open && <FileDrawer id={open} onClose={() => setOpen(null)} onOpen={setOpen} onChanged={figures.reload} />}
    </Stack>
  );
}
