/** What a site tells search engines: its sitemap and robots.txt, the addresses in them, and what is left out and why. */
import { ScrollBox, Stat, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { siteApi, type SearchEngines as Answer } from '../api.ts';
import { CopyField, day, Loaded, Nothing, useSite } from '../common.tsx';

function Addresses({ label, last, rows }: Readonly<{ label: string; last: string; rows: ReadonlyArray<readonly [string, string, string]> }>) {
  return (
    <Paper variant="outlined">
      <ScrollBox label={label}>
        <Table size="small" aria-label={label}>
          <TableHead><TableRow><TableCell>Address</TableCell><TableCell>Title</TableCell><TableCell>{last}</TableCell></TableRow></TableHead>
          <TableBody>
            {rows.map(([path, title, more]) => <TableRow key={path}><TableCell><code>{path}</code></TableCell><TableCell>{title}</TableCell><TableCell>{more}</TableCell></TableRow>)}
          </TableBody>
        </Table>
      </ScrollBox>
    </Paper>
  );
}

export function SearchEngines({ site }: Readonly<{ site: string }>) {
  const { org } = useSite();
  const state = useApi<Answer>(siteApi(org, `sites/${encodeURIComponent(site)}/search-engines`));
  return (
    <Loaded state={state}>
      {(data) => (
        <Stack spacing={2}>
          {!data.origin && <Alert severity="warning">This site has no domain, so its sitemap is empty. Add one in the site's settings.</Alert>}
          {data.hidden && <Alert severity="info">Search engines are asked to stay away from this whole site. Change it in the site's settings when the site is ready.</Alert>}
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: 'repeat(4, 1fr)' }, gap: 1.5 }}>
            <Stat label="In the sitemap" value={data.addresses.length} />
            <Stat label="Left out" value={data.leftOut.length} />
          </Box>
          <CopyField label="Sitemap address" value={data.sitemapUrl} help="Your site serves this at /sitemap.xml. Give that address to Google Search Console and Bing." />
          <CopyField label="Robots address" value={data.robotsUrl} help="Your site serves this at /robots.txt." />
          <Typography variant="subtitle2" component="h2">robots.txt now</Typography>
          <Paper variant="outlined" component="pre" sx={{ m: 0, p: 1.5, fontSize: 13, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{data.robots}</Paper>
          <Typography variant="subtitle2" component="h2">What search engines get</Typography>
          {data.addresses.length
            ? <Addresses label="Addresses in the sitemap" last="Changed" rows={data.addresses.map((a) => [a.path, a.title, day(a.updatedAt)] as const)} />
            : <Nothing>Nothing yet. Publish a page to put it in the sitemap.</Nothing>}
          {data.leftOut.length > 0 && (
            <>
              <Typography variant="subtitle2" component="h2">What they do not get</Typography>
              <Addresses label="Pages left out" last="Why" rows={data.leftOut.map((a) => [a.path, a.title, a.reason] as const)} />
            </>
          )}
        </Stack>
      )}
    </Loaded>
  );
}
