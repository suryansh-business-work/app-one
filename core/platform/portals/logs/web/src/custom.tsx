import type { CustomSections } from '@dashapp/platform-ui';
import { ErrorLogs, LogsExplorer } from './Explorer.tsx';
import { MessageLogs, PaymentLogs } from './MessageLogs.tsx';
import { Monitoring } from './Monitoring.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  explorer: LogsExplorer,
  'error-logs': ErrorLogs,
  monitoring: Monitoring,
  'message-logs': MessageLogs,
  'payment-logs': PaymentLogs,
};
