import { PortalApp, type PortalDefinition } from '@dashapp/platform-ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import portal from '../../portal.json';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PortalApp definition={portal as PortalDefinition} />
  </StrictMode>,
);
