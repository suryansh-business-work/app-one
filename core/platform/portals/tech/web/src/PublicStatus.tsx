/**
 * The status page: what every service does now and did the last 90 days, open incidents with their updates, planned
 * work and what is over. Visitors read it at `/s/<token>` without sign-in and may report a problem; the Status page
 * section shows the same board as a preview.
 */
import { ApiError, Card, ColorModeProvider, Form, formatDateTime, FormSelect, FormSubmit, FormText, request, useApi, useSchemaForm } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { PageIncident, PublicStatus } from './api.ts';
import { Loading, percent, Status, UptimeBars } from './common.tsx';
import { PictureField, type Sent } from './pictures.tsx';
import { reportSchema } from './schemas.ts';

/** The token of a status page's address, or null for the portal itself. */
export const statusToken = (pathname: string) => /^\/s\/([\w-]+)\/?$/.exec(pathname)?.[1] ?? null;

const OVERALL: Record<string, { tone: 'success' | 'warning' | 'error' | 'info'; text: string }> = {
  operational: { tone: 'success', text: 'Everything works.' },
  degraded: { tone: 'warning', text: 'Some services have trouble.' },
  partial: { tone: 'error', text: 'Some services are down.' },
  down: { tone: 'error', text: 'Our services are down.' },
  maintenance: { tone: 'info', text: 'Planned work is going on.' },
};

const when = (at: string | null) => (at ? formatDateTime(at) : '');

function Incident({ incident: i }: Readonly<{ incident: PageIncident }>) {
  return (
    <Box component="article" sx={{ '& + &': { mt: 2, pt: 2, borderTop: 1, borderColor: 'divider' } }}>
      <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="subtitle1" component="h3">{i.title}</Typography>
        <Status value={i.status} />
      </Stack>
      <Typography variant="caption" color="text.secondary" component="p">
        {[when(i.startedAt), i.resolvedAt && `resolved ${when(i.resolvedAt)}`, i.services?.join(', ')].filter(Boolean).join(' · ')}
      </Typography>
      {i.impact && <Typography variant="body2" sx={{ mt: 1 }}>{i.impact}</Typography>}
      {i.updates.length > 0 && (
        <Box component="ul" aria-label={`Updates: ${i.title}`} sx={{ m: 0, mt: 1, pl: 2 }}>
          {i.updates.map((u) => (
            <Typography key={`${u.at}${u.message}`} component="li" variant="body2" sx={{ mb: 0.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
              {u.message} <Typography variant="caption" color="text.secondary">{when(u.at)}</Typography>
            </Typography>
          ))}
        </Box>
      )}
    </Box>
  );
}

export function StatusBoard({ page }: Readonly<{ page: PublicStatus }>) {
  const overall = OVERALL[page.overall] ?? OVERALL.operational!;
  const groups = [...new Set(page.services.map((s) => s.group ?? ''))].sort();
  return (
    <Stack spacing={2}>
      <Alert severity={overall.tone}>
        {overall.text}{page.checkedAt && ` Checked ${when(page.checkedAt)}.`}
      </Alert>
      {page.open.length > 0 && <Card title="Happening now">{page.open.map((i) => <Incident key={`${i.title}${i.startedAt}`} incident={i} />)}</Card>}
      {page.maintenance.length > 0 && (
        <Card title="Planned work">
          {page.maintenance.map((m) => (
            <Box key={`${m.title}${m.startsAt}`} sx={{ '& + &': { mt: 1.5 } }}>
              <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                <Typography variant="subtitle1" component="h3">{m.title}</Typography>
                <Status value={m.status} />
              </Stack>
              <Typography variant="caption" color="text.secondary" component="p">{when(m.startsAt)} to {when(m.endsAt)}{m.services?.length ? ` · ${m.services.join(', ')}` : ''}</Typography>
              {m.details && <Typography variant="body2">{m.details}</Typography>}
            </Box>
          ))}
        </Card>
      )}
      {groups.map((group) => (
        <Card key={group} title={group || 'Services'}>
          {page.services.filter((s) => (s.group ?? '') === group).map((s) => (
            <Box key={s.name} sx={{ '& + &': { mt: 2 } }}>
              <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 0.5 }}>
                <Typography variant="body2" sx={{ fontWeight: 600, flexGrow: 1 }}>{s.name}</Typography>
                <Typography variant="caption" color="text.secondary">{percent(s.uptime)} in 90 days</Typography>
                <Status value={s.state} />
              </Stack>
              {s.description && <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 0.5 }}>{s.description}</Typography>}
              <UptimeBars label={`${s.name}, day by day`} days={s.days} />
            </Box>
          ))}
        </Card>
      ))}
      {page.past.length > 0 && <Card title="Past incidents">{page.past.map((i) => <Incident key={`${i.title}${i.startedAt}`} incident={i} />)}</Card>}
    </Stack>
  );
}

/** "Something is wrong?": what a visitor saw. `website` is a field people never see; only robots fill it in. */
function ReportForm({ token, path, services }: Readonly<{ token: string; path: string; services: string[] }>) {
  const [sent, setSent] = useState(false);
  const [pictures, setPictures] = useState<Sent[]>([]);
  const form = useSchemaForm(reportSchema, {
    defaultValues: { summary: '', details: '', email: '', service: '', website: '' },
    onSubmit: async (report) => {
      await request(path, { method: 'POST', body: { ...report, screenshots: pictures.map((p) => p.id) } });
      setSent(true);
    },
  });
  return (
    <Card title="Something is wrong?">
      {sent ? <Alert severity="success">Thank you. The team has your report.</Alert> : (
        <Form form={form}>
          <FormText name="summary" label="What went wrong" required />
          {services.length > 0 && <FormSelect name="service" label="Where" none="I am not sure" options={services.map((s) => ({ value: s, label: s }))} />}
          <FormText name="details" label="What were you doing?" multiline minRows={3} />
          <PictureField token={token} sent={pictures} onChange={setPictures} />
          <FormText name="email" label="Your email (optional)" type="email" autoComplete="email" />
          <Box aria-hidden sx={{ position: 'absolute', left: -9999 }}><input {...form.register('website')} tabIndex={-1} autoComplete="off" /></Box>
          <FormSubmit busyLabel="Sending…" sx={{ alignSelf: 'flex-start' }}>Send report</FormSubmit>
        </Form>
      )}
    </Card>
  );
}

type Answer = { org: { name: string; logo: string | null }; page: PublicStatus };

function Visitor({ token }: Readonly<{ token: string }>) {
  const path = `/api/t/${encodeURIComponent(token)}`;
  const { data, error } = useApi<Answer>(path);
  if (!data) {
    if (!error) return <Loading />;
    const gone = error instanceof ApiError && error.status < 500;
    return <Alert severity="info">{gone ? 'There is no status page at this address.' : 'This page could not be opened. Please try again in a moment.'}</Alert>;
  }
  const { org, page } = data;
  return (
    <Stack spacing={2}>
      <Box>
        {org.logo && <Box component="img" src={org.logo} alt="" sx={{ maxHeight: 48, maxWidth: 200, mb: 1 }} />}
        <Typography variant="subtitle1" component="p">{org.name}</Typography>
        <Typography variant="h1">{page.title}</Typography>
        {page.intro && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{page.intro}</Typography>}
      </Box>
      <StatusBoard page={page} />
      {page.acceptReports && <ReportForm token={token} path={path} services={page.services.map((s) => s.name)} />}
    </Stack>
  );
}

/** The public page with the dashapp theme (light or dark, as the visitor's system prefers). */
export function PublicPage({ token }: Readonly<{ token: string }>) {
  return (
    <ColorModeProvider>
      <Box component="main" sx={{ minHeight: '100vh', bgcolor: 'background.default', py: { xs: 2, sm: 6 }, px: 2 }}>
        <Box sx={{ maxWidth: 840, mx: 'auto' }}><Visitor token={token} /></Box>
      </Box>
    </ColorModeProvider>
  );
}
