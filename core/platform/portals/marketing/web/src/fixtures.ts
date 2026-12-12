/** Sessions and the definition for the page tests. */
import type { PortalDefinition } from '@dashapp/platform-ui';
import { sessionAs } from '@dashapp/platform-ui/testing';
import portal from '../../portal.json';

export const owner = sessionAs('marketing', 'owner', 'owner@acme.com');
export const member = sessionAs('marketing', 'member', 'sam@acme.com');
export const definition = portal as PortalDefinition;
export const API = '/api/o/acme';
