import AddCircleOutline from '@mui/icons-material/AddCircleOutlineOutlined';
import ArrowOutward from '@mui/icons-material/ArrowOutward';
import FolderOpen from '@mui/icons-material/FolderOpenOutlined';
import Inventory from '@mui/icons-material/Inventory2Outlined';
import MenuBook from '@mui/icons-material/MenuBookOutlined';
import OpenInNew from '@mui/icons-material/OpenInNew';
import Settings from '@mui/icons-material/SettingsOutlined';
import { alpha, Alert, Box, Button, Card, CardContent, IconButton, Skeleton, Stack, Typography } from '@mui/material';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, useApi, vscodeUrl, type Overview } from '../api.ts';
import { BrandMark } from '../components/Brand.tsx';
import { OverviewCard } from '../components/OverviewCard.tsx';
import { StandardsChart } from '../components/StandardsChart.tsx';
import { StatusChip } from '../components/StatusChip.tsx';
import { accent } from '../theme.ts';

function ListRow({ icon, title, subtitle, to, href }: { icon: ReactNode; title: string; subtitle?: ReactNode; to?: string; href?: string }) {
  const linkProps = to ? { component: Link, to } : { href };
  return (
    <Stack direction="row" spacing={2} sx={{ alignItems: 'center', p: 1.5, borderRadius: 1, border: 1, borderColor: 'divider', bgcolor: 'action.hover' }}>
      <Box sx={{ width: 40, height: 40, borderRadius: 1, display: 'grid', placeItems: 'center', border: 1, borderColor: 'divider', bgcolor: 'background.paper' }}>{icon}</Box>
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography sx={{ fontWeight: 600 }} noWrap>{title}</Typography>
        {subtitle}
      </Box>
      <IconButton {...linkProps} aria-label={`Open ${title}`} sx={{ borderRadius: 1, bgcolor: alpha(accent.main, 0.15), color: accent.light, '&:hover': { bgcolor: alpha(accent.main, 0.28) } }}>
        <ArrowOutward fontSize="small" />
      </IconButton>
    </Stack>
  );
}

export function DashboardPage() {
  const { data, error, reload } = useApi<Overview>('/overview');
  const [openError, setOpenError] = useState<string | null>(null);

  const openRepo = async () => {
    try {
      await api('/open-folder', { method: 'POST', body: { target: 'repo' } });
      setOpenError(null);
    } catch (err) {
      setOpenError(err instanceof Error ? err.message : 'Could not open folder');
    }
  };

  if (error) return <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>;
  if (!data) return <Skeleton variant="rounded" height={420} />;

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 2 }}>
        <BrandMark size={48} />
        <Box sx={{ flexGrow: 1 }}>
          <Typography variant="h4" component="h2">Standards Portal</Typography>
          <Typography color="text.secondary">Manage standards, configuration and new apps from one place.</Typography>
        </Box>
        <Button variant="contained" size="large" startIcon={<AddCircleOutline />} component={Link} to="/create">Create app</Button>
      </Stack>
      {openError && <Alert severity="error">{openError}</Alert>}
      {!data.db.connected && <Alert severity="warning">MongoDB is offline: {data.db.error ?? 'not connected'}. Run <code>npm run db:start</code> in <code>core/portal</code>.</Alert>}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '7fr 4fr' }, gap: 2 }}>
        <StandardsChart />
        <OverviewCard overview={data} onChanged={() => void reload()} />
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: '4fr 7fr' }, gap: 2 }}>
        <Card>
          <CardContent>
            <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography variant="h6" component="h3">Recent projects</Typography>
              <Button size="small" variant="outlined" component={Link} to="/projects">View all</Button>
            </Stack>
            <Stack spacing={1.5}>
              {data.recentJobs.length === 0 && <Typography color="text.secondary">No projects yet. Create your first app.</Typography>}
              {data.recentJobs.map((job) => (
                <ListRow key={job.id} icon={<Inventory fontSize="small" />} title={job.displayName} to={`/projects/${job.id}`} subtitle={<StatusChip status={job.status} />} />
              ))}
            </Stack>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 2, flexWrap: 'wrap', gap: 1 }}>
              <Typography variant="h6" component="h3" sx={{ flexGrow: 1 }}>Quick actions</Typography>
              <Button size="small" variant="outlined" startIcon={<OpenInNew />} href={vscodeUrl(data.repoRoot)}>Open in VS Code</Button>
              <Button size="small" variant="outlined" startIcon={<FolderOpen />} onClick={() => void openRepo()}>Open folder</Button>
            </Stack>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 1.5 }}>
              <ListRow icon={<MenuBook fontSize="small" />} title="Edit standards" to="/standards" />
              <ListRow icon={<Settings fontSize="small" />} title="Create-app skill" to="/config?file=skills%2Fcreate-app%2FSKILL.md" />
              <ListRow icon={<Settings fontSize="small" />} title="Update-app skill" to="/config?file=skills%2Fupdate-app%2FSKILL.md" />
              <ListRow icon={<Settings fontSize="small" />} title="Apps CI workflow" to="/config?file=.github%2Fworkflows%2Fapps-ci.yml" />
              <ListRow icon={<Settings fontSize="small" />} title="Portal settings" to="/config?tab=settings" />
            </Box>
          </CardContent>
        </Card>
      </Box>
    </Stack>
  );
}
