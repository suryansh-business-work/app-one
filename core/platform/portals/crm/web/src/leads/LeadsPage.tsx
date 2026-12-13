/**
 * The Leads section: the table at `/o/:org/leads`, a new lead at `…/leads/new`, the form at `…/leads/:id/edit` and the
 * lead's page at `…/leads/:id` (with its tabs, and the call window that stays open across the section). Anything else
 * under the section is "not found".
 */
import { sectionPath, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useLocation, useNavigate } from 'react-router-dom';
import { CallProvider } from './detail/CallWindow.tsx';
import { LeadView } from './detail/LeadView.tsx';
import { LeadEditor } from './LeadEditor.tsx';
import { LeadList } from './LeadList.tsx';

export type LeadsRoute = { page: 'list' } | { page: 'new' } | { page: 'edit'; id: string } | { page: 'view'; id: string } | { page: 'missing' };

/** Which page a path under the section is. */
export function routeOf(rest: string): LeadsRoute {
  const parts = rest.split('/').filter(Boolean).map(decodeURIComponent);
  if (parts.length === 0) return { page: 'list' };
  if (parts.length === 1 && parts[0] === 'new') return { page: 'new' };
  if (parts.length === 1) return { page: 'view', id: parts[0]! };
  if (parts.length === 2 && parts[1] === 'edit') return { page: 'edit', id: parts[0]! };
  return { page: 'missing' };
}

export function NotFound({ onBack }: Readonly<{ onBack: () => void }>) {
  return (
    <Stack spacing={2} sx={{ alignItems: 'flex-start', py: 4 }}>
      <Typography variant="h5" component="h1">Page not found</Typography>
      <Typography color="text.secondary">There is nothing at this address. The lead may have been deleted, or the link is wrong.</Typography>
      <Button variant="contained" onClick={onBack}>Back to leads</Button>
    </Stack>
  );
}

export function LeadsPage(props: Readonly<{ title: string }>) {
  return <CallProvider><LeadsRoutes {...props} /></CallProvider>;
}

function LeadsRoutes({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const base = sectionPath(org.slug, 'leads');
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const rest = pathname.startsWith(base) ? pathname.slice(base.length) : '';
  const route = routeOf(rest);
  const go = (to: string) => navigate(`${base}${to}`);

  switch (route.page) {
    case 'list':
      return <LeadList title={title} onOpen={(id) => go(`/${id}`)} onEdit={(id) => go(`/${id}/edit`)} onNew={() => go('/new')} />;
    case 'new':
      return (
        <Stack spacing={2}>
          <Typography variant="h5" component="h1">New lead</Typography>
          <LeadEditor sectionPath={base} onCancel={() => go('')} onSaved={(id) => go(`/${id}`)} onCreated={(id) => navigate(`${base}/${id}/edit`, { replace: true })} />
        </Stack>
      );
    case 'edit':
      return (
        <Stack spacing={2}>
          <Typography variant="h5" component="h1">Edit lead</Typography>
          <LeadEditor id={route.id} sectionPath={base} onCancel={() => go(`/${route.id}`)} onSaved={(id) => go(`/${id}`)} />
        </Stack>
      );
    case 'view':
      return <LeadView key={route.id} id={route.id} sectionPath={base} onEdit={() => go(`/${route.id}/edit`)} />;
    default:
      return <NotFound onBack={() => go('')} />;
  }
}
