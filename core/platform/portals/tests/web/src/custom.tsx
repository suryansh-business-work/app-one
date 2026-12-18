/** The portal's own pages, by the id of their section in portal.json. */
import type { CustomSections } from '@dashapp/platform-ui';
import { Cases } from './Cases.tsx';
import { Ci } from './Ci.tsx';
import { Flaky } from './Flaky.tsx';
import { ManualRuns } from './ManualRuns.tsx';
import { Quality } from './Quality.tsx';
import { Runs } from './Runs.tsx';
import { Settings } from './Settings.tsx';

export const custom: CustomSections = {
  quality: Quality,
  runs: Runs,
  flaky: Flaky,
  ci: Ci,
  cases: Cases,
  'manual-runs': ManualRuns,
  settings: Settings,
};
