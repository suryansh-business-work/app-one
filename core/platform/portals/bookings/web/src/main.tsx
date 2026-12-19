import { PortalApp, type PortalDefinition } from '@dashapp/platform-ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import portal from '../../portal.json';
import { custom } from './custom.tsx';
import { BookingApp } from './public/BookingApp.tsx';
import { bookingOrgOf } from './public/page.ts';

// Anybody opens an organization's booking page without signing in; everything else is the portal.
const org = bookingOrgOf(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>{org ? <BookingApp org={org} /> : <PortalApp definition={portal as PortalDefinition} custom={custom} />}</StrictMode>,
);
