import { PortalApp, type PortalDefinition } from '@dashapp/platform-ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import portal from '../../portal.json';
import { custom } from './custom.tsx';
import { PublicPage, statusToken } from './PublicStatus.tsx';

// `/s/<token>` is the status page visitors read without sign-in; everything else is the portal.
const token = statusToken(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {token ? <PublicPage token={token} /> : <PortalApp definition={portal as PortalDefinition} custom={custom} />}
  </StrictMode>,
);
