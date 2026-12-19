import type { CustomSections } from '@dashapp/platform-ui';
import { Alerts } from './Alerts.tsx';
import { Costs, Growth, Revenue, Testing } from './Dashboards.tsx';
import { Events } from './Events.tsx';
import { Funnels } from './Funnels.tsx';
import { Journeys } from './Journeys.tsx';
import { Insights } from './Insights.tsx';
import { Live } from './Live.tsx';
import { Mails } from './Mails.tsx';
import { MyDashboards } from './MyDashboards.tsx';
import { ProductOverview } from './ProductOverview.tsx';
import { Reports } from './Reports.tsx';
import { Retention } from './Retention.tsx';
import { Clickstream, Screens } from './Screens.tsx';
import { Sessions } from './Sessions.tsx';
import { TimeSpent } from './TimeSpent.tsx';
import { Tracking } from './Tracking.tsx';
import { TrackingHealth } from './TrackingHealth.tsx';
import { Users } from './Users.tsx';
import { Visitors } from './Visitors.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  dashboards: MyDashboards,
  insights: Insights,
  product: ProductOverview,
  visitors: Visitors,
  live: Live,
  events: Events,
  sessions: Sessions,
  screens: Screens,
  journeys: Journeys,
  clickstream: Clickstream,
  funnels: Funnels,
  retention: Retention,
  'time-spent': TimeSpent,
  users: Users,
  tracking: Tracking,
  'tracking-health': TrackingHealth,
  growth: Growth,
  revenue: Revenue,
  costs: Costs,
  testing: Testing,
  alerts: Alerts,
  mails: Mails,
  reports: Reports,
};
