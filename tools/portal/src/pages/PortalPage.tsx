import { Alert, Box, Breadcrumbs, Button, Link as MuiLink, MenuItem, Skeleton, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getPortal, PORTALS, portalPath } from '../../server/portals/registry.ts';
import { useApi } from '../api.ts';
import { portalApi, type PortalState } from '../components/portal/api.ts';
import { PortalIcon } from '../components/portal/icons.tsx';
import { PortalSection } from '../components/portal/PortalSection.tsx';
import { StatusChip } from '../components/StatusChip.tsx';

/**
 * /projects/:id/portal/:portal — one portal (CRM, Tech, Marketing, Communication, Analytics …) of one app.
 * Everything on the page comes from the portal definition; the section is kept in ?tab= so views can be shared.
 */
export function PortalPage() {
  const { id = '', portal: portalId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const portal = getPortal(portalId);
  const { data, error, reload, setData } = useApi<PortalState>(portal ? portalApi(id, portal.id) : null);

  if (!portal) {
    return <Alert severity="error" action={<Button component={Link} to={`/projects/${id}`}>Back to the app</Button>}>There is no “{portalId}” portal. Choose one of: {PORTALS.map((p) => p.name).join(', ')}.</Alert>;
  }
  const section = portal.sections.find((item) => item.id === params.get('tab')) ?? portal.sections[0];
  const openSection = (next: string) => setParams(next === portal.sections[0]?.id ? {} : { tab: next });

  return (
    <Stack spacing={2}>
      <Breadcrumbs aria-label="Breadcrumb">
        <MuiLink component={Link} to="/projects" underline="hover" color="inherit">Projects</MuiLink>
        <MuiLink component={Link} to={`/projects/${id}`} underline="hover" color="inherit">{data?.project.displayName ?? 'App'}</MuiLink>
        <Typography color="text.primary" aria-current="page">{portal.name}</Typography>
      </Breadcrumbs>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1.5 }}>
        <Box sx={{ width: 40, height: 40, borderRadius: 1, display: 'grid', placeItems: 'center', border: 1, borderColor: 'divider', bgcolor: 'action.hover' }}>
          <PortalIcon icon={portal.icon} />
        </Box>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography variant="h4" component="h2">{portal.name}</Typography>
          <Typography variant="body2" color="text.secondary">{portal.tagline}{data ? ` · ${data.project.displayName}` : ''}</Typography>
        </Box>
        {data && <StatusChip status={data.project.status} />}
        <TextField select label="Portal" value={portal.id} onChange={(event) => void navigate(portalPath(id, event.target.value))} sx={{ minWidth: 180 }}>
          {PORTALS.map((item) => <MenuItem key={item.id} value={item.id}>{item.name}</MenuItem>)}
        </TextField>
      </Stack>
      <Tabs variant="scrollable" scrollButtons="auto" value={section?.id ?? false} onChange={(_, value: string) => openSection(value)} aria-label={`${portal.name} sections`}>
        {portal.sections.map((item) => <Tab key={item.id} value={item.id} label={item.label} />)}
      </Tabs>
      {error && <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>}
      {!data && !error && <Skeleton variant="rounded" height={420} />}
      {data && section && (
        <PortalSection
          key={section.id} projectId={id} portal={portal} section={section} state={data}
          onState={setData} onReload={() => void reload()} onOpenSection={openSection}
        />
      )}
    </Stack>
  );
}
