import type { CustomSections } from '@dashapp/platform-ui';
import { CallsDashboard } from './CallsDashboard.tsx';
import { EmailDashboard } from './EmailDashboard.tsx';
import { EmailTemplates } from './EmailTemplates.tsx';
import { Fragments } from './Fragments.tsx';
import { CallEvents, Calls, EmailLogs, OtpLogs, SlackLogs, WhatsappLogs } from './Logs.tsx';
import { MailPreferences } from './MailPreferences.tsx';
import { OtpAnalytics } from './OtpAnalytics.tsx';
import { SendingRules } from './SendingRules.tsx';
import { SlackWorkspace } from './SlackWorkspace.tsx';
import { Dashboard, WhatsappDashboard } from './Traffic.tsx';
import { WhatsappTemplates } from './WhatsappTemplates.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  dashboard: Dashboard,
  'sending-rules': SendingRules,
  'email-dashboard': EmailDashboard,
  'email-templates': EmailTemplates,
  fragments: Fragments,
  'email-logs': EmailLogs,
  'mail-preferences': MailPreferences,
  'whatsapp-dashboard': WhatsappDashboard,
  'whatsapp-templates': WhatsappTemplates,
  'whatsapp-logs': WhatsappLogs,
  slack: SlackWorkspace,
  'slack-logs': SlackLogs,
  'otp-logs': OtpLogs,
  'otp-analytics': OtpAnalytics,
  'calls-dashboard': CallsDashboard,
  calls: Calls,
  'call-events': CallEvents,
};
