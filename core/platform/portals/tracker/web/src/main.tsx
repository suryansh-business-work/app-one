import { ColorModeProvider, PortalApp, type PortalDefinition } from '@dashapp/platform-ui';
import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import portal from '../../portal.json';
import { Connect } from './Connect.tsx';
import { custom } from './custom.tsx';
import { DownloadPage } from './Downloads.tsx';

// `/connect` is where the desktop app sends a person to sign in, `/downloads` is the public page with the app's files
// (no sign-in); everything else is the portal.
const PAGES: Record<string, ReactNode> = {
  '/connect': <ColorModeProvider><Connect query={window.location.search} /></ColorModeProvider>,
  '/downloads': <ColorModeProvider><DownloadPage /></ColorModeProvider>,
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {PAGES[window.location.pathname.replace(/\/+$/, '')] ?? <PortalApp definition={portal as PortalDefinition} custom={custom} />}
  </StrictMode>,
);
