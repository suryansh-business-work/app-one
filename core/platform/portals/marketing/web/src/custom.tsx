import type { CustomSections } from '@dashapp/platform-ui';
import { Activity } from './Activity.tsx';
import { Analytics } from './Analytics.tsx';
import { Approvals } from './Approvals.tsx';
import { Audiences } from './Audiences.tsx';
import { Banners } from './Banners.tsx';
import { Calendar } from './Calendar.tsx';
import { Campaigns } from './campaigns/Campaigns.tsx';
import { Coupons } from './Coupons.tsx';
import { CustomerInbox } from './CustomerInbox.tsx';
import { Inbox } from './Inbox.tsx';
import { Links } from './Links.tsx';
import { Preferences } from './Preferences.tsx';
import { PushDevices } from './PushDevices.tsx';
import { Sequences } from './Sequences.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  campaigns: Campaigns,
  calendar: Calendar,
  approvals: Approvals,
  audiences: Audiences,
  preferences: Preferences,
  sequences: Sequences,
  links: Links,
  coupons: Coupons,
  inbox: Inbox,
  'customer-notifications': CustomerInbox,
  'push-devices': PushDevices,
  banners: Banners,
  analytics: Analytics,
  activity: Activity,
};
