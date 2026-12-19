/** A site on the organization's own domains: the DNS records to set for each, and whether the site answers there now. */
import { formatDateTime, request, StatusChip, type Tone, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { siteApi, type DomainState, type Domains as Answer, type SiteDomain } from '../api.ts';
import { CopyField, Loaded, Nothing, useAct, useSite } from '../common.tsx';

const STATES: Record<DomainState, readonly [string, Tone, string]> = {
  works: ['Works', 'good', 'The domain is proven and points here. The site answers at it.'],
  elsewhere: ['Points elsewhere', 'warn', 'The domain is proven, but it leads to another server. Set the second record.'],
  unproven: ['Not proven', 'warn', 'The first record is missing, so the site does not answer here. A new record can take some hours to show.'],
  unknown: ['Not checked', 'neutral', 'Set both records at whoever runs your domain, then check.'],
  ours: ['Not served', 'neutral', 'This address belongs to the platform. Use a domain of your own.'],
};

function DomainCard({ domain: d, addresses }: Readonly<{ domain: SiteDomain; addresses: string[] }>) {
  const [label, tone, words] = STATES[d.state];
  const [proof, pointer] = d.records;
  return (
    <Paper variant="outlined" component="section" aria-label={d.host} sx={{ p: 2 }}>
      <Stack spacing={1.5}>
        <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Typography variant="h3" component="h2" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{d.host}</Typography>
          <StatusChip label={label} tone={tone} />
          {d.state === 'works' && <Link href={`https://${d.host}`} target="_blank" rel="noopener noreferrer">Open</Link>}
        </Stack>
        <Typography variant="body2" color="text.secondary">
          {words}{d.found.length > 0 && d.state !== 'works' ? ` It points to ${d.found.join(', ')} now.` : ''}{d.checkedAt ? ` Last checked ${formatDateTime(d.checkedAt)}.` : ''}
        </Typography>
        {d.state !== 'ours' && (
          <>
            <Typography variant="subtitle2" component="h3">1. A TXT record proves the domain is yours</Typography>
            <CopyField label={`TXT name for ${d.host}`} value={proof.name} />
            <CopyField label={`TXT value for ${d.host}`} value={proof.value} />
            <Typography variant="subtitle2" component="h3">2. A CNAME record points it here</Typography>
            <CopyField label={`CNAME value for ${d.host}`} value={pointer.value}
              help={addresses.length ? `A bare domain like example.com takes no CNAME: set an A record to ${addresses.join(' or ')} there.` : undefined} />
          </>
        )}
      </Stack>
    </Paper>
  );
}

export function Domains({ site }: Readonly<{ site: string }>) {
  const { org } = useSite();
  const act = useAct();
  const path = siteApi(org, `sites/${encodeURIComponent(site)}/domains`);
  const state = useApi<Answer>(path);
  const check = () => act(() => request(`${path}/check`, { method: 'POST' }), { done: 'The domains are checked' }).then((ok) => { if (ok) state.reload(); });
  return (
    <Loaded state={state}>
      {(data) => (
        <Stack spacing={2}>
          {!data.active && <Alert severity="warning">This site is off, so it answers at none of its domains.</Alert>}
          {data.items.length === 0 ? <Nothing>No domains yet. Add one in the site's settings.</Nothing> : (
            <>
              <Stack direction="row" sx={{ gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="body2" sx={{ flex: '1 1 240px' }}>Set these records where you bought the domain. They are looked at again every few hours.</Typography>
                <Button variant="contained" onClick={() => void check()}>Check now</Button>
              </Stack>
              {data.items.map((d) => <DomainCard key={d.host} domain={d} addresses={data.addresses} />)}
            </>
          )}
        </Stack>
      )}
    </Loaded>
  );
}
