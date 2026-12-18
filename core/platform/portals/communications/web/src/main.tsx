import { PortalApp, type PortalDefinition } from '@dashapp/platform-ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import portal from '../../portal.json';
import { custom } from './custom.tsx';
import { preferenceToken, PublicPreferences } from './PublicPreferences.tsx';

// `/s/<token>` is the "Unsubscribe" page of an email (no sign-in); everything else is the portal.
const token = preferenceToken(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {token ? <PublicPreferences token={token} /> : <PortalApp definition={portal as PortalDefinition} custom={custom} />}
  </StrictMode>,
);
