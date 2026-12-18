import type { CustomSections } from '@dashapp/platform-ui';
import { Alerts } from './Alerts.tsx';
import { ErrorLogs, LogsExplorer } from './Explorer.tsx';
import { Keys } from './Keys.tsx';
import { MessageLogs, PaymentLogs } from './MessageLogs.tsx';
import { Monitoring } from './Monitoring.tsx';
import { Settings } from './Settings.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  explorer: LogsExplorer,
  'error-logs': ErrorLogs,
  monitoring: Monitoring,
  'message-logs': MessageLogs,
  'payment-logs': PaymentLogs,
  'alert-rules': Alerts,
  'api-keys': Keys,
  settings: Settings,
};
