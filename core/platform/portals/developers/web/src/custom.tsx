import type { CustomSections } from '@dashapp/platform-ui';
import { ApiClients } from './ApiClients.tsx';
import { ApiDocs } from './ApiDocs.tsx';
import { ApiKeys } from './ApiKeys.tsx';
import { Deliveries } from './Deliveries.tsx';
import { Health } from './Health.tsx';
import { IntegrationLogs } from './IntegrationLogs.tsx';
import { Overview } from './Overview.tsx';
import { RequestLogs } from './RequestLogs.tsx';
import { Webhooks } from './Webhooks.tsx';

/** Pages for the `custom` sections in portal.json, and the overview. */
export const custom: CustomSections = {
  overview: Overview,
  health: Health,
  'api-keys': ApiKeys,
  'api-clients': ApiClients,
  'api-docs': ApiDocs,
  webhooks: Webhooks,
  'webhook-deliveries': Deliveries,
  'api-requests': RequestLogs,
  'integration-logs': IntegrationLogs,
};
