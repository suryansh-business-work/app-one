import ArrowBack from '@mui/icons-material/ArrowBack';
import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import { Alert, Box, Button, Skeleton, Tab, Tabs } from '@mui/material';
import { useCallback, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { portalPath } from '../../server/portals/registry.ts';
import { Page } from '../components/Page.tsx';
import { DeleteProjectDialog } from '../components/project/DeleteProjectDialog.tsx';
import { ReleaseTab } from '../components/release/ReleaseTab.tsx';
import type { ProjectConfig } from '../../server/projectConfig.ts';
import { api, useApi, vscodeUrl, type JobSummary } from '../api.ts';
import { AppIntegrationsTab } from '../components/project/AppIntegrationsTab.tsx';
import { ProjectOverview } from '../components/project/ProjectOverview.tsx';
import { PromptTab } from '../components/project/PromptTab.tsx';
import { RunLog } from '../components/project/RunLog.tsx';
import { StatusChip } from '../components/StatusChip.tsx';
import { monoFont } from '../theme.ts';

const TABS = ['overview', 'prompts', 'integrations', 'release', 'log'] as const;
type TabKey = (typeof TABS)[number];

export function ProjectDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [deleting, setDeleting] = useState(false);
  const tab: TabKey = TABS.find((key) => key === params.get('tab')) ?? 'overview';
  const { data, error, reload, setData } = useApi<ProjectConfig>(`/projects/${id}/config`);

  const onStatus = useCallback((job: JobSummary) => {
    setData((current) => (current ? { ...current, project: { ...current.project, ...job } } : current));
    // A finished run may have created folders; refresh the structure and file checks.
    if (job.status !== 'running') void reload();
  }, [setData, reload]);

  const cancel = async () => {
    await api(`/jobs/${id}/cancel`, { method: 'POST' }).catch(() => undefined);
  };

  // Store analytics moved to the Analytics portal; old links land there.
  if (params.get('tab') === 'analytics') return <Navigate to={portalPath(id, 'analytics', 'store')} replace />;
  if (error) return <Alert severity="error" action={<Button onClick={() => void reload()}>Retry</Button>}>{error}</Alert>;
  if (!data) return <Skeleton variant="rounded" height={420} />;
  const { project } = data;

  return (
    <Page
      width="wide" title={project.displayName} badge={<StatusChip status={project.status} />}
      back={<Button component={Link} to="/projects" startIcon={<ArrowBack />} sx={{ ml: -1 }}>Projects</Button>}
      description={<Box component="span" sx={{ fontFamily: monoFont, fontSize: 13 }}>{project.projectDir}</Box>}
      actions={<>
        {project.status === 'running' && <Button color="error" variant="outlined" onClick={() => void cancel()}>Cancel run</Button>}
        {project.status !== 'running' && (
          <Button color="error" variant="outlined" startIcon={<DeleteOutline />} onClick={() => setDeleting(true)}>Delete</Button>
        )}
        {project.projectExists && <Button variant="contained" href={vscodeUrl(project.projectDir)}>Open in VS Code</Button>}
      </>}
    >
      <DeleteProjectDialog
        project={deleting ? project : null}
        onClose={() => setDeleting(false)}
        onDeleted={() => void navigate('/projects')}
      />
      <Tabs variant="scrollable" scrollButtons="auto" value={tab} onChange={(_, value: TabKey) => setParams(value === 'overview' ? {} : { tab: value })} aria-label="Project sections">
        <Tab value="overview" label="Overview" />
        <Tab value="prompts" label="Prompts" />
        <Tab value="integrations" label="Integrations" />
        <Tab value="release" label="Release" />
        <Tab value="log" label="Run log" />
      </Tabs>
      {tab === 'overview' && <ProjectOverview config={data} onOpenIntegrations={() => setParams({ tab: 'integrations' })} />}
      {tab === 'prompts' && <PromptTab projectId={id} projectExists={project.projectExists} />}
      {tab === 'integrations' && <AppIntegrationsTab projectId={id} projectName={project.displayName} />}
      {tab === 'release' && <ReleaseTab projectId={id} projectName={project.displayName} />}
      {/* Keep the log mounted so status updates continue on other tabs. */}
      <Box sx={{ display: tab === 'log' ? 'block' : 'none' }}>
        <RunLog id={id} onStatus={onStatus} />
      </Box>
    </Page>
  );
}
