import type { IntegrationDef } from './types.ts';

/** Product analytics. Project tokens are designed to ship in clients; management keys stay on the server. */
export const ANALYTICS_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'mixpanel', name: 'Mixpanel', slot: 'analytics', scopes: ['global', 'app'], envScoped: true,
    description: 'Product analytics: events, funnels and retention.',
    docsUrl: 'https://docs.mixpanel.com/docs/orgs-and-projects/service-accounts', brand: { color: '#7856FF', monogram: 'MP' },
    fields: [
      { key: 'projectToken', label: 'Project token', type: 'text', required: true, pattern: '^[0-9a-f]{32}$', help: 'Project settings → Access keys.', envVar: 'MIXPANEL_TOKEN', public: true },
      { key: 'projectId', label: 'Project ID', type: 'text', pattern: String.raw`^\d{1,12}$`, help: 'Project settings → Overview.', envVar: 'MIXPANEL_PROJECT_ID' },
      { key: 'region', label: 'Data residency', type: 'select', required: true, defaultValue: 'us', options: [{ value: 'us', label: 'US' }, { value: 'eu', label: 'EU' }, { value: 'in', label: 'India' }], help: 'Where the project stores data.', envVar: 'MIXPANEL_REGION' },
      { key: 'serviceAccountUsername', label: 'Service account username', type: 'text', pattern: String.raw`^\S{3,}$`, help: 'Organization settings → Service accounts. Needed for the connection test and exports.', envVar: 'MIXPANEL_SERVICE_ACCOUNT_USERNAME' },
      { key: 'serviceAccountSecret', label: 'Service account secret', type: 'secret', help: 'Shown once when the service account is created.', envVar: 'MIXPANEL_SERVICE_ACCOUNT_SECRET' },
    ],
  },
  {
    id: 'posthog', name: 'PostHog', slot: 'analytics', scopes: ['global', 'app'], envScoped: true,
    description: 'Product analytics, feature flags and session replay.',
    docsUrl: 'https://posthog.com/docs/api', brand: { color: '#F54E00', monogram: 'PH' },
    fields: [
      { key: 'projectApiKey', label: 'Project API key', type: 'text', required: true, pattern: '^phc_[A-Za-z0-9]{20,}$', patternMessage: 'Project API keys start with phc_', help: 'Project settings → Project API key.', envVar: 'POSTHOG_KEY', public: true },
      { key: 'host', label: 'Ingestion host', type: 'select', required: true, defaultValue: 'https://us.i.posthog.com', options: [{ value: 'https://us.i.posthog.com', label: 'US Cloud' }, { value: 'https://eu.i.posthog.com', label: 'EU Cloud' }], help: 'Where the project lives.', envVar: 'POSTHOG_HOST', public: true },
      { key: 'projectId', label: 'Project ID', type: 'text', pattern: String.raw`^\d{1,12}$`, help: 'Project settings → Project ID.', envVar: 'POSTHOG_PROJECT_ID' },
      { key: 'personalApiKey', label: 'Personal API key', type: 'secret', pattern: '^phx_[A-Za-z0-9]{20,}$', patternMessage: 'Personal API keys start with phx_', help: 'Optional, for reading data from the server.', envVar: 'POSTHOG_PERSONAL_API_KEY' },
    ],
  },
  {
    id: 'amplitude', name: 'Amplitude', slot: 'analytics', scopes: ['global', 'app'], envScoped: true,
    description: 'Product analytics and experiments.',
    docsUrl: 'https://amplitude.com/docs/apis/authentication', brand: { color: '#1E61F0', monogram: 'AM' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'text', required: true, pattern: '^[0-9a-f]{32}$', help: 'Settings → Projects → your project → General.', envVar: 'AMPLITUDE_API_KEY', public: true },
      { key: 'secretKey', label: 'Secret key', type: 'secret', pattern: '^[0-9a-f]{32}$', help: 'Needed for the connection test and the Dashboard REST API.', envVar: 'AMPLITUDE_SECRET_KEY' },
      { key: 'region', label: 'Data center', type: 'select', required: true, defaultValue: 'us', options: [{ value: 'us', label: 'US' }, { value: 'eu', label: 'EU' }], help: 'Where the project stores data.', envVar: 'AMPLITUDE_REGION' },
    ],
  },
  {
    id: 'clarity', name: 'Microsoft Clarity', slot: 'analytics', scopes: ['global', 'app'], envScoped: true,
    description: 'Heatmaps and session recordings for websites.',
    docsUrl: 'https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-data-export-api', brand: { color: '#0078D4', monogram: 'MC' },
    fields: [
      { key: 'projectId', label: 'Project ID', type: 'text', required: true, pattern: '^[a-z0-9]{8,12}$', help: 'Settings → Overview → Project ID.', envVar: 'CLARITY_PROJECT_ID', public: true },
      { key: 'apiToken', label: 'Data export API token', type: 'secret', pattern: String.raw`^\S{20,}$`, help: 'Settings → Data export → Generate new API token. Needed for the connection test.', envVar: 'CLARITY_API_TOKEN' },
    ],
  },
  {
    id: 'plausible', name: 'Plausible', slot: 'analytics', scopes: ['global', 'app'], envScoped: true,
    description: 'Privacy-friendly website analytics, cloud or self-hosted.',
    docsUrl: 'https://plausible.io/docs/stats-api', brand: { color: '#5850EC', monogram: 'PL' },
    fields: [
      { key: 'domain', label: 'Site domain', type: 'text', required: true, pattern: String.raw`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`, placeholder: 'example.com', help: 'The site ID, as added in Plausible.', envVar: 'PLAUSIBLE_DOMAIN', public: true },
      { key: 'host', label: 'Plausible URL', type: 'url', required: true, defaultValue: 'https://plausible.io', help: 'https://plausible.io, or your self-hosted address.', envVar: 'PLAUSIBLE_HOST', public: true },
      { key: 'apiKey', label: 'Stats API key', type: 'secret', pattern: String.raw`^\S{20,}$`, help: 'Account settings → API keys. Needed for the connection test.', envVar: 'PLAUSIBLE_API_KEY' },
    ],
  },
];
