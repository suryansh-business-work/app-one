import type { CustomSections } from '@dashapp/platform-ui';
import { Connections } from './Connections.tsx';
import { Guide } from './Guide.tsx';
import { ModelsPage } from './ModelsPage.tsx';
import { PortalsPage } from './PortalsPage.tsx';
import { ShipmentsPage } from './ShipmentsPage.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = { 'ai-models': ModelsPage, connections: Connections, guide: Guide, portals: PortalsPage, shipments: ShipmentsPage };
