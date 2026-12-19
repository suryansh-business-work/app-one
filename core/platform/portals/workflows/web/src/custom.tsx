import type { CustomSections } from '@dashapp/platform-ui';
import { Approvals } from './Approvals.tsx';
import { Dashboard } from './Dashboard.tsx';
import { Decisions } from './Decisions.tsx';
import { Runs } from './Runs.tsx';
import { Schedules } from './Schedules.tsx';
import { Settings } from './Settings.tsx';
import { Workflows } from './Workflows.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  dashboard: Dashboard,
  workflows: Workflows,
  runs: Runs,
  approvals: Approvals,
  schedules: Schedules,
  decisions: Decisions,
  settings: Settings,
};
