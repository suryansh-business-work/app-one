import { PortalApp, type PortalDefinition } from '@dashapp/platform-ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import portal from '../../portal.json';
import { custom } from './custom.tsx';
import { PublicPage, publicPage } from './PublicPage.tsx';

// `/s/<token>` (a personal link) and `/help/<organization>` open without sign-in; everything else is the portal.
const open = publicPage(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {open ? <PublicPage page={open} /> : <PortalApp definition={portal as PortalDefinition} custom={custom} />}
  </StrictMode>,
);
