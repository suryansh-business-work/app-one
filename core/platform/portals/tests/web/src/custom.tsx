/** The portal's own pages, by the id of their section in portal.json. */
import type { CustomSections } from '@dashapp/platform-ui';
import { Cases } from './Cases.tsx';
import { Ci } from './Ci.tsx';
import { Code } from './Code.tsx';
import { Flaky } from './Flaky.tsx';
import { ManualRuns } from './ManualRuns.tsx';
import { Overview } from './Overview.tsx';
import { Quality } from './Quality.tsx';
import { Runs } from './Runs.tsx';
import { Scenarios } from './Scenarios.tsx';
import { Screens } from './Screens.tsx';
import { Settings } from './Settings.tsx';
import { Speed } from './Speed.tsx';

export const custom: CustomSections = {
  overview: Overview,
  quality: Quality,
  runs: Runs,
  scenarios: Scenarios,
  flaky: Flaky,
  speed: Speed,
  code: Code,
  ci: Ci,
  cases: Cases,
  'manual-runs': ManualRuns,
  screens: Screens,
  settings: Settings,
};
