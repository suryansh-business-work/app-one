/** Sessions and paths for the Admin page tests. */
import { sessionAs } from '@dashapp/platform-ui/testing';
import type { PortalDefinition } from '@dashapp/platform-ui';
import portal from '../../portal.json';

/** The portal's own definition: the choices its pages read (`useChoices`). */
export const definition = portal as unknown as PortalDefinition;

export const owner = sessionAs('admin', 'owner', 'owner@acme.com');
export const member = sessionAs('admin', 'member', 'asha@acme.com');
export const M = '/api/o/acme/m';
export const ADMIN = '/api/o/acme/admin';
