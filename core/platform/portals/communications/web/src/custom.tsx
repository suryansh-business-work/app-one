import type { CustomSections } from '@dashapp/platform-ui';
import { CallsDashboard } from './CallsDashboard.tsx';
import { EmailDashboard } from './EmailDashboard.tsx';
import { EmailLogs } from './EmailLogs.tsx';
import { EmailTemplates } from './EmailTemplates.tsx';
import { Fragments } from './Fragments.tsx';
import { MailPreferences } from './MailPreferences.tsx';
import { OtpAnalytics } from './OtpAnalytics.tsx';
import { SlackWorkspace } from './SlackWorkspace.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  'email-dashboard': EmailDashboard,
  'email-templates': EmailTemplates,
  fragments: Fragments,
  'email-logs': EmailLogs,
  'mail-preferences': MailPreferences,
  slack: SlackWorkspace,
  'otp-analytics': OtpAnalytics,
  'calls-dashboard': CallsDashboard,
};
