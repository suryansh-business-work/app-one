import type { GroupDef, GroupId, IntegrationDef, SlotDef, SlotId } from './types.ts';

/**
 * The taxonomy shared with the Integrations portal (core/platform/portals/integrations): groups are the vertical tabs,
 * in this order, and slots their sub-categories. Only one integration per slot and scope is the default; the default
 * that is also active is the one apps use.
 */
export const GROUPS: readonly GroupDef[] = [
  {
    id: 'storage', name: 'Storage', summary: 'Where uploaded files, images and videos are kept and served from.',
    slots: [{ id: 'storage', name: 'Storage', summary: 'Uploads from apps go to the default storage.' }],
  },
  {
    id: 'stores', name: 'Mobile stores', summary: 'Store accounts and builds shared by every iOS and Android app.',
    slots: [
      { id: 'app-store', name: 'App Store', summary: 'App Store Connect: TestFlight and App Store uploads, builds and download reports.' },
      { id: 'play-store', name: 'Google Play', summary: 'Google Play Console: track uploads, release status and install reports.' },
      { id: 'app-builds', name: 'App builds', summary: 'Cloud builds and store submissions.' },
    ],
  },
  {
    id: 'code', name: 'Code', summary: 'Where app repositories live and release workflows run.',
    slots: [{ id: 'code', name: 'Code hosting', summary: 'Repositories, workflows and environment secrets.' }],
  },
  {
    id: 'communications', name: 'Communications', summary: 'Team chat, email, SMS, sign-in codes, WhatsApp and calls.',
    slots: [
      { id: 'chat', name: 'Team chat', summary: 'Create, build and release updates to team channels.' },
      { id: 'email', name: 'Email', summary: 'Transactional email that apps send.' },
      { id: 'sms', name: 'SMS', summary: 'Text messages and OTPs to phone numbers.' },
      { id: 'otp', name: 'Sign-in codes', summary: 'One-time codes the provider sends and checks.' },
      { id: 'whatsapp', name: 'WhatsApp', summary: 'Template messages to customers who opted in.' },
      { id: 'voice', name: 'Calls', summary: 'Outbound calls and call flows.' },
    ],
  },
  {
    id: 'maps', name: 'Maps', summary: 'Maps, address search and geocoding.',
    slots: [{ id: 'maps', name: 'Maps', summary: 'Map tiles, places and geocoding in apps.' }],
  },
  {
    id: 'social', name: 'Social media', summary: 'Brand accounts for sign-in and publishing.',
    slots: [
      { id: 'facebook', name: 'Facebook', summary: 'Facebook Login and posts to the brand Page.' },
      { id: 'instagram', name: 'Instagram', summary: 'Posts and insights of an Instagram professional account.' },
      { id: 'threads', name: 'Threads', summary: 'Posts and replies on a Threads profile.' },
      { id: 'linkedin', name: 'LinkedIn', summary: 'Sign in with LinkedIn and company page posts.' },
      { id: 'youtube', name: 'YouTube', summary: 'Channel data and video uploads.' },
      { id: 'x', name: 'X', summary: 'Posts and profile lookups on X.' },
    ],
  },
  {
    id: 'domains', name: 'Domain control', summary: 'Registrars and DNS providers of the app domains.',
    slots: [{ id: 'domains', name: 'Domains and DNS', summary: 'Domain names and their DNS records.' }],
  },
  {
    id: 'analytics', name: 'Analytics', summary: 'Product and website analytics.',
    slots: [{ id: 'analytics', name: 'Analytics', summary: 'Where app and website events are counted.' }],
  },
  {
    id: 'ai', name: 'AI', summary: 'Language models that app servers call.',
    slots: [{ id: 'ai', name: 'AI models', summary: 'The model provider an app’s server uses.' }],
  },
  {
    id: 'infrastructure', name: 'Infrastructure', summary: 'Databases, servers and domains of each app (super-admin only).',
    slots: [
      { id: 'database', name: 'Database', summary: 'The MongoDB database an app’s server stores its records in.' },
      { id: 'deploy', name: 'Server', summary: 'The server the deployment pipeline deploys to.' },
      { id: 'dns-config', name: 'DNS configuration', summary: 'Root domain, app hosts and records for each environment.' },
    ],
  },
];

const BY_SLOT = new Map<SlotId, { group: GroupDef; slot: SlotDef }>(GROUPS.flatMap((group) => group.slots.map((slot) => [slot.id, { group, slot }] as const)));

export function slotInfo(slot: SlotId): { group: GroupDef; slot: SlotDef } {
  const found = BY_SLOT.get(slot);
  if (!found) throw new Error(`Unknown slot ${slot}`);
  return found;
}

export function groupOf(def: Pick<IntegrationDef, 'slot'>): GroupId {
  return slotInfo(def.slot).group.id;
}

/** Slots whose default and active integration is exported to each app environment as <SLOT>_PROVIDER. */
export const PROVIDER_SLOTS: readonly SlotId[] = ['storage', 'email', 'sms', 'whatsapp', 'voice', 'maps', 'analytics', 'ai'];

export function providerVariable(slot: SlotId): string {
  return `${slot.toUpperCase().replaceAll('-', '_')}_PROVIDER`;
}

/** `EMAIL_PROVIDER=postal` and so on, for every provider slot that has an integration in use. */
export function providerVariables(inUse: Partial<Record<SlotId, string | null>>): Record<string, string> {
  return Object.fromEntries(PROVIDER_SLOTS.flatMap((slot) => {
    const id = inUse[slot];
    return id ? [[providerVariable(slot), id]] : [];
  }));
}
