import type { CustomSections } from '@dashapp/platform-ui';
import { Connections } from './Connections.tsx';
import { Guide } from './Guide.tsx';
import { PortalsPage } from './PortalsPage.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = { connections: Connections, guide: Guide, portals: PortalsPage };
