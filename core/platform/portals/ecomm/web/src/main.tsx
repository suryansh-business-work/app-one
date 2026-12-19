import { PortalApp, type PortalDefinition } from '@dashapp/platform-ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import portal from '../../portal.json';
import { custom } from './custom.tsx';
import { shopOf, StoreApp } from './store/StoreApp.tsx';

// Anybody opens the organization's shop page (`/p/<org>`) without signing in; everything else is the portal.
const shop = shopOf(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {shop ? <StoreApp org={shop} /> : <PortalApp definition={portal as PortalDefinition} custom={custom} />}
  </StrictMode>,
);
