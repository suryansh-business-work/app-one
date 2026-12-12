import { Alert, Stack, Typography } from '@mui/material';
import type { PortalDef, SectionDef } from '../../../server/portals/types.ts';
import { AnalyticsTab } from '../analytics/AnalyticsTab.tsx';
import { DnsPanel } from '../project/DnsPanel.tsx';
import { EnvironmentPanel } from '../project/EnvironmentPanel.tsx';
import type { PortalState } from './api.ts';
import { DatabasesSection } from './DatabasesSection.tsx';
import { IntegrationsSection } from './IntegrationsSection.tsx';
import { ModuleSection } from './ModuleSection.tsx';
import { OverviewSection } from './OverviewSection.tsx';
import { SettingsSection } from './SettingsSection.tsx';

type Props = Readonly<{
  projectId: string; portal: PortalDef; section: SectionDef; state: PortalState;
  onState: (state: PortalState) => void; onReload: () => void; onOpenSection: (id: string) => void;
}>;

/** Renders one section of a portal from its kind. A new section kind is the only thing that needs new UI code. */
export function PortalSection({ projectId, portal, section, state, onState, onReload, onOpenSection }: Props) {
  const description = section.description && <Typography variant="body2" color="text.secondary">{section.description}</Typography>;
  switch (section.kind) {
    case 'overview':
      return <OverviewSection projectId={projectId} portal={portal} state={state} onOpenSection={onOpenSection} />;
    case 'module': {
      const module = state.modules.find((item) => item.id === section.module);
      return module ? <ModuleSection key={module.id} projectId={projectId} portalId={portal.id} module={module} /> : <Alert severity="error">Unknown module {section.module}</Alert>;
    }
    case 'integrations':
      return <IntegrationsSection projectId={projectId} portal={portal} onChanged={onReload} />;
    case 'environment':
      return (
        <Stack spacing={1.5}>
          {description}
          <Typography variant="body2" color="text.secondary">Custom variables from the Variables section are included and replace integration values with the same name.</Typography>
          {/* Sections remount when opened, so the panel always shows the latest variables. */}
          <EnvironmentPanel projectId={projectId} refreshKey="portal" />
        </Stack>
      );
    case 'dns':
      return <DnsPanel projectId={projectId} projectName={state.project.displayName} />;
    case 'databases':
      return <DatabasesSection projectId={projectId} />;
    case 'store-analytics':
      return <AnalyticsTab projectId={projectId} />;
    case 'settings':
      return <SettingsSection projectId={projectId} portal={portal} state={state} onSaved={onState} />;
    default:
      return <Alert severity="warning">This section type is not supported yet.</Alert>;
  }
}
