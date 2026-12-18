import type { CustomSections } from '@dashapp/platform-ui';
import { Calls } from './calls.tsx';
import { Dashboard } from './Dashboard.tsx';
import { FeaturesDashboard } from './FeaturesDashboard.tsx';
import { Flows } from './Flows.tsx';
import { History } from './History.tsx';
import { LibraryDashboard } from './LibraryDashboard.tsx';
import { Limits } from './Limits.tsx';
import { LimitSettings } from './LimitSettings.tsx';
import { Models } from './Models.tsx';
import { MonitoringSettings } from './MonitoringSettings.tsx';
import { Prompts } from './Prompts.tsx';
import { Requests } from './Requests.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  dashboard: Dashboard,
  'features-dashboard': FeaturesDashboard,
  'library-dashboard': LibraryDashboard,
  prompts: Prompts,
  flows: Flows,
  limits: Limits,
  history: History,
  requests: Requests,
  'limit-settings': LimitSettings,
  models: Models,
  usage: Calls,
  'monitoring-settings': MonitoringSettings,
};
