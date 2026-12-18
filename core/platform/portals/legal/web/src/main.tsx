import { PortalApp, type PortalDefinition } from '@dashapp/platform-ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import portal from '../../portal.json';
import { custom } from './custom.tsx';
import { PublicApp, visitOf } from './PublicApp.tsx';

// An emailed link and the organization's legal pages open without sign-in; everything else is the portal.
const visit = visitOf(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {visit ? <PublicApp visit={visit} /> : <PortalApp definition={portal as PortalDefinition} custom={custom} />}
  </StrictMode>,
);
