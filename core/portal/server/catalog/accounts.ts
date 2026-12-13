import type { IntegrationDef } from './types.ts';

/** Code hosting and domain accounts shared by every app (global only, one setting for all environments). */
export const ACCOUNT_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'gitlab', name: 'GitLab', slot: 'code', scopes: ['global'], envScoped: false,
    description: 'GitLab.com or a self-managed GitLab for app repositories and pipelines.',
    docsUrl: 'https://docs.gitlab.com/user/profile/personal_access_tokens/', brand: { color: '#FC6D26', monogram: 'GL' },
    fields: [
      { key: 'baseUrl', label: 'GitLab URL', type: 'url', required: true, defaultValue: 'https://gitlab.com', help: 'https://gitlab.com, or your self-managed instance.' },
      { key: 'token', label: 'Access token', type: 'secret', required: true, pattern: '^(glpat-)?[A-Za-z0-9_.-]{20,}$', help: 'A personal, group or project access token with the api scope.' },
      { key: 'namespace', label: 'Group or user', type: 'text', pattern: '^[A-Za-z0-9_.][A-Za-z0-9_./-]{0,254}$', placeholder: 'my-company', help: 'Where app repositories are created.' },
    ],
  },
  {
    id: 'bitbucket', name: 'Bitbucket', slot: 'code', scopes: ['global'], envScoped: false,
    description: 'Bitbucket Cloud workspace for app repositories and pipelines.',
    docsUrl: 'https://support.atlassian.com/bitbucket-cloud/docs/using-api-tokens/', brand: { color: '#0052CC', monogram: 'BB' },
    fields: [
      { key: 'email', label: 'Atlassian account email', type: 'email', required: true, help: 'API tokens sign in with the account email.' },
      { key: 'apiToken', label: 'API token', type: 'secret', required: true, pattern: String.raw`^\S{20,}$`, help: 'Atlassian account → Security → API tokens, with Bitbucket scopes (repositories and pipelines).' },
      { key: 'workspace', label: 'Workspace', type: 'text', pattern: '^[a-z0-9_-]{1,62}$', placeholder: 'my-company', help: 'The workspace ID from bitbucket.org/<workspace>.' },
    ],
  },
  {
    id: 'hostinger', name: 'Hostinger', slot: 'domains', scopes: ['global'], envScoped: false,
    description: 'Domains and DNS zones registered with Hostinger.',
    docsUrl: 'https://developers.hostinger.com/', brand: { color: '#673DE6', monogram: 'HO' },
    fields: [
      { key: 'apiToken', label: 'API token', type: 'secret', required: true, pattern: String.raw`^\S{20,}$`, help: 'hPanel → Account → API → New token.' },
    ],
  },
  {
    id: 'godaddy', name: 'GoDaddy', slot: 'domains', scopes: ['global'], envScoped: false,
    description: 'Domains and DNS records registered with GoDaddy.',
    docsUrl: 'https://developer.godaddy.com/getstarted', brand: { color: '#1BDBDB', monogram: 'GD' },
    fields: [
      { key: 'token', label: 'Personal access token', type: 'secret', pattern: String.raw`^\S{20,}$`, help: 'Developer dashboard → Personal access tokens. Leave blank to use an API key and secret.' },
      { key: 'apiKey', label: 'API key (legacy)', type: 'text', pattern: '^[A-Za-z0-9_]{10,}$', help: 'Older API key, used only without a personal access token.' },
      { key: 'apiSecret', label: 'API secret (legacy)', type: 'secret', pattern: '^[A-Za-z0-9_]{10,}$', help: 'Secret of the older API key.' },
      { key: 'environment', label: 'Environment', type: 'select', required: true, defaultValue: 'api.godaddy.com', options: [{ value: 'api.godaddy.com', label: 'Production (api.godaddy.com)' }, { value: 'api.ote-godaddy.com', label: 'Test (api.ote-godaddy.com)' }], help: 'OTE is GoDaddy’s test environment.' },
    ],
  },
  {
    id: 'digitalocean', name: 'DigitalOcean', slot: 'domains', scopes: ['global'], envScoped: false,
    description: 'Domains and DNS records hosted on DigitalOcean.',
    docsUrl: 'https://docs.digitalocean.com/reference/api/create-personal-access-token/', brand: { color: '#0080FF', monogram: 'DO' },
    fields: [
      { key: 'apiToken', label: 'Personal access token', type: 'secret', required: true, pattern: '^dop_v1_[a-f0-9]{64}$', patternMessage: 'Personal access tokens start with dop_v1_', help: 'API → Tokens, with domain read and write scopes.' },
    ],
  },
];
