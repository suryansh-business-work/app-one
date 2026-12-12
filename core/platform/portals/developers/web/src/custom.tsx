import type { CustomSections } from '@dashapp/platform-ui';
import { ApiDocs } from './ApiDocs.tsx';
import { ApiKeys } from './ApiKeys.tsx';
import { IntegrationLogs } from './IntegrationLogs.tsx';
import { RequestLogs } from './RequestLogs.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  'api-keys': ApiKeys,
  'api-requests': RequestLogs,
  'api-docs': ApiDocs,
  'integration-logs': IntegrationLogs,
};
