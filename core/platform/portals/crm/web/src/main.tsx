import { PortalApp, type PortalDefinition } from '@dashapp/platform-ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import portal from '../../portal.json';
import { custom } from './custom.tsx';
import { PublicSurvey, surveyToken } from './leads/surveys/PublicSurvey.tsx';

// `/s/<token>` is a public survey page (no sign-in); everything else is the portal.
const token = surveyToken(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {token ? <PublicSurvey token={token} /> : <PortalApp definition={portal as PortalDefinition} custom={custom} />}
  </StrictMode>,
);
