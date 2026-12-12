import type { IntegrationDef } from './types.ts';

const UUID = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
const HOST = String.raw`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`;
const IP_OR_HOST = String.raw`^((25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}|([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})$`;

/** Shared store, build, developer and infrastructure accounts. */
export const PLATFORM_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'apple', name: 'App Store Connect', category: 'Stores and builds', scopes: ['global'], envScoped: false,
    description: 'One API key for every iOS app: TestFlight and App Store uploads, build status and download reports.',
    docsUrl: 'https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api',
    brand: { color: '#0D96F6', monogram: 'AS' },
    fields: [
      { key: 'issuerId', label: 'Issuer ID', type: 'text', required: true, pattern: UUID, patternMessage: 'Enter the Issuer ID (a UUID)', help: 'Users and Access → Integrations → App Store Connect API.' },
      { key: 'keyId', label: 'Key ID', type: 'text', required: true, pattern: '^[A-Z0-9]{10}$', patternMessage: 'Enter the 10-character Key ID', help: 'Use a key with the App Manager role.' },
      { key: 'privateKey', label: 'Private key (.p8)', type: 'multiline-secret', required: true, pattern: '-----BEGIN PRIVATE KEY-----', patternMessage: 'Paste the whole .p8 file', help: 'Including the BEGIN and END lines.' },
      { key: 'teamId', label: 'Team ID', type: 'text', pattern: '^[A-Z0-9]{10}$', help: 'From the Apple Developer membership page.' },
      { key: 'vendorNumber', label: 'Vendor number', type: 'text', pattern: String.raw`^\d{6,12}$`, help: 'Payments and Financial Reports. Needed for download analytics.' },
    ],
  },
  {
    id: 'google', name: 'Google Play Console', category: 'Stores and builds', scopes: ['global'], envScoped: false,
    description: 'One service account for every Android app: track uploads, release status and install reports.',
    docsUrl: 'https://developers.google.com/android-publisher/getting_started',
    brand: { color: '#01875F', monogram: 'GP' },
    fields: [
      { key: 'serviceAccountJson', label: 'Service account JSON key', type: 'multiline-secret', required: true, pattern: String.raw`"type":\s*"service_account"`, patternMessage: 'Paste the service account JSON key file', help: 'Invite it in Play Console → Users and permissions with release and report access.' },
      { key: 'developerId', label: 'Developer account ID', type: 'text', pattern: String.raw`^\d{10,25}$`, help: 'The number in the Play Console URL. Needed for install analytics.' },
      { key: 'reportsBucket', label: 'Reports bucket', type: 'text', pattern: '^[a-z0-9][a-z0-9._-]{2,62}$', placeholder: 'pubsite_prod_rev_…', help: 'Defaults to pubsite_prod_rev_<developer ID>.' },
    ],
  },
  {
    id: 'expo', name: 'Expo (EAS)', category: 'Stores and builds', scopes: ['global'], envScoped: false,
    description: 'Builds every app with EAS Build and submits with EAS Submit.',
    docsUrl: 'https://docs.expo.dev/accounts/programmatic-access/',
    brand: { color: '#1C2024', monogram: 'EX' },
    fields: [
      { key: 'token', label: 'Access token', type: 'secret', required: true, pattern: '^[A-Za-z0-9_-]+$', help: 'A robot token from expo.dev → Access tokens.' },
      { key: 'owner', label: 'Account or organization', type: 'text', pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,38}$', help: 'The Expo owner for app projects.' },
    ],
  },
  {
    id: 'github', name: 'GitHub', category: 'Developer tools', scopes: ['global'], envScoped: false,
    description: 'Starts release workflows, reads run status and stores credentials in repository environments.',
    docsUrl: 'https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens',
    brand: { color: '#181717', monogram: 'GH' },
    fields: [
      { key: 'owner', label: 'Owner', type: 'text', required: true, pattern: '^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$', help: 'User or organization that owns app repositories.' },
      { key: 'defaultBranch', label: 'Staging branch', type: 'text', required: true, defaultValue: 'staging', pattern: String.raw`^[\w./-]+$`, help: 'Branch that staging builds and releases use.' },
      { key: 'identifierPrefix', label: 'App identifier prefix', type: 'text', required: true, pattern: String.raw`^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)+$`, placeholder: 'com.example', help: 'New apps get <prefix>.<name> as bundle ID and package.' },
      { key: 'token', label: 'Token', type: 'secret', pattern: '^[A-Za-z0-9_]+$', help: 'Fine-grained token with Actions, Environments, Secrets and Variables write. Blank uses your GitHub CLI login.' },
    ],
  },
  {
    id: 'slack', name: 'Slack', category: 'Developer tools', scopes: ['global'], envScoped: false,
    description: 'Posts create, build and release updates. Each app picks its own channel.',
    docsUrl: 'https://api.slack.com/authentication/basics',
    brand: { color: '#4A154B', monogram: 'SL' },
    fields: [
      { key: 'botToken', label: 'Bot token', type: 'secret', required: true, pattern: '^xoxb-', patternMessage: 'Paste a bot token that starts with xoxb-', help: 'Scopes: chat:write, files:write, channels:read, groups:read.' },
      { key: 'defaultChannelId', label: 'Default channel ID', type: 'text', pattern: '^[CG][A-Z0-9]{8,}$', placeholder: 'C0123456789', help: 'Used when an app has no channel of its own.' },
    ],
  },
  {
    id: 'cloudflare', name: 'Cloudflare', category: 'Infrastructure', scopes: ['global', 'app'], envScoped: false,
    description: 'DNS, proxy and TLS for app domains. Apps can use their own zone.',
    docsUrl: 'https://developers.cloudflare.com/fundamentals/api/get-started/create-token/',
    brand: { color: '#F38020', monogram: 'CF' },
    fields: [
      { key: 'apiToken', label: 'API token', type: 'secret', required: true, pattern: '^[A-Za-z0-9_-]{30,}$', help: 'A token with Zone → DNS → Edit for the zones you manage.' },
      { key: 'accountId', label: 'Account ID', type: 'text', pattern: '^[0-9a-f]{32}$', help: 'Cloudflare dashboard → Account home.' },
      { key: 'zoneId', label: 'Zone ID', type: 'text', required: true, pattern: '^[0-9a-f]{32}$', help: 'The domain zone where app records are created.' },
    ],
  },
  {
    id: 'dns', name: 'DNS configuration', category: 'Infrastructure', scopes: ['global', 'app'], envScoped: true,
    description: 'Domains for each environment. Globally a root domain and server; per app the exact host names, applied through Cloudflare.',
    docsUrl: 'https://developers.cloudflare.com/dns/manage-dns-records/',
    brand: { color: '#5B6CFF', monogram: 'DNS' },
    fields: [
      { key: 'rootDomain', label: 'Root domain', type: 'text', required: true, pattern: HOST, placeholder: 'example.com', help: 'New apps get <app>.<root> in production and <app>.staging.<root> in staging.', scopes: ['global'] },
      { key: 'appDomain', label: 'App domain', type: 'text', required: true, pattern: HOST, placeholder: 'petcare.example.com', help: 'Web app and website host.', envVar: 'APP_DOMAIN', public: true, scopes: ['app'] },
      { key: 'apiDomain', label: 'API domain', type: 'text', required: true, pattern: HOST, placeholder: 'api.petcare.example.com', help: 'GraphQL server host.', envVar: 'API_DOMAIN', public: true, scopes: ['app'] },
      { key: 'target', label: 'Server address', type: 'text', required: true, pattern: IP_OR_HOST, patternMessage: 'Enter an IPv4 address or host name', help: 'VPS IPv4 (creates A records) or host name (creates CNAME records).' },
      { key: 'proxied', label: 'Proxy through Cloudflare', type: 'boolean', defaultValue: 'true', help: 'Hides the server IP and adds Cloudflare TLS and caching.' },
      { key: 'records', label: 'Additional records', type: 'records', defaultValue: '[]', help: 'For example, SPF, DKIM and DMARC TXT records from Postal.', scopes: ['app'] },
    ],
  },
  {
    id: 'mongodb', name: 'MongoDB (app database)', category: 'Infrastructure', scopes: ['global', 'app'], envScoped: true, requiredBy: 'standards/DATABASE.md',
    description: 'The database the app’s server stores its records in, separate for staging and production.',
    docsUrl: 'https://www.mongodb.com/docs/manual/reference/connection-string/',
    brand: { color: '#00684A', monogram: 'MDB' },
    fields: [
      { key: 'uri', label: 'Connection string', type: 'secret', required: true, pattern: String.raw`^mongodb(\+srv)?://\S+$`, patternMessage: 'Enter a connection string that starts with mongodb:// or mongodb+srv://', placeholder: 'mongodb+srv://user:password@cluster/app?retryWrites=true&w=majority', help: 'A replica set connection string (see standards/DATABASE.md).', envVar: 'MONGODB_URI' },
      { key: 'dbName', label: 'Database name', type: 'text', pattern: '^[A-Za-z0-9_-]{1,63}$', patternMessage: 'Use letters, numbers, hyphens and underscores', placeholder: 'pet_care_staging', help: 'Leave blank to use the database named in the connection string.', envVar: 'MONGODB_DB_NAME', scopes: ['app'] },
    ],
  },
  {
    id: 'ssh', name: 'Server (SSH deploy)', category: 'Infrastructure', scopes: ['global', 'app'], envScoped: true,
    description: 'The VPS the app’s server is deployed to over SSH. Used by the deployment pipeline only, never by the app.',
    docsUrl: 'https://man.openbsd.org/ssh',
    brand: { color: '#4D4D4D', monogram: 'SSH' },
    fields: [
      { key: 'host', label: 'Host', type: 'text', required: true, pattern: IP_OR_HOST, patternMessage: 'Enter an IPv4 address or host name', placeholder: '203.0.113.10', help: 'Server address.', envVar: 'DEPLOY_SSH_HOST', deployOnly: true },
      { key: 'port', label: 'Port', type: 'number', defaultValue: '22', help: 'SSH port.', envVar: 'DEPLOY_SSH_PORT', deployOnly: true },
      { key: 'user', label: 'User', type: 'text', required: true, pattern: '^[a-z_][a-z0-9_-]{0,31}$', patternMessage: 'Enter a Linux user name such as deploy', placeholder: 'deploy', help: 'A non-root user that owns the app folder.', envVar: 'DEPLOY_SSH_USER', deployOnly: true },
      { key: 'privateKey', label: 'Private key', type: 'multiline-secret', required: true, pattern: '^-----BEGIN [A-Z ]*PRIVATE KEY-----', patternMessage: 'Paste the whole private key, starting with -----BEGIN', help: 'A key used only for deployment, without a passphrase. Add its public key to the user’s authorized_keys.', envVar: 'DEPLOY_SSH_KEY', deployOnly: true },
      { key: 'knownHosts', label: 'Host key (known_hosts line)', type: 'text', required: true, placeholder: '203.0.113.10 ssh-ed25519 AAAA…', help: 'Output of ssh-keyscan for the host, so deployments refuse an unknown server.', envVar: 'DEPLOY_SSH_KNOWN_HOSTS', deployOnly: true },
      { key: 'path', label: 'App folder on the server', type: 'text', required: true, pattern: '^/[A-Za-z0-9._/-]+$', patternMessage: 'Enter an absolute path such as /srv/pet-care/staging', placeholder: '/srv/pet-care/staging', help: 'Where this app and environment are deployed.', envVar: 'DEPLOY_PATH', deployOnly: true, scopes: ['app'] },
    ],
  },
];
