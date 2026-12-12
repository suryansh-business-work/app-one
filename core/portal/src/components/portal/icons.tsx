import Campaign from '@mui/icons-material/CampaignOutlined';
import Dns from '@mui/icons-material/DnsOutlined';
import Forum from '@mui/icons-material/ForumOutlined';
import Insights from '@mui/icons-material/InsightsOutlined';
import PeopleAlt from '@mui/icons-material/PeopleAltOutlined';
import Widgets from '@mui/icons-material/WidgetsOutlined';
import type { SvgIconProps } from '@mui/material';
import type { ComponentType } from 'react';

/** Portal definitions name an icon key; the browser maps it to an MUI icon. Unknown keys get a generic icon. */
const ICONS: Record<string, ComponentType<SvgIconProps>> = {
  crm: PeopleAlt, tech: Dns, marketing: Campaign, communication: Forum, analytics: Insights,
};

export function PortalIcon({ icon, ...props }: Readonly<{ icon: string } & SvgIconProps>) {
  const Icon = ICONS[icon] ?? Widgets;
  return <Icon {...props} />;
}
