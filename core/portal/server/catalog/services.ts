import type { IntegrationDef } from './types.ts';

const PHONE = String.raw`^\+?[1-9]\d{7,14}$`;
const PHONE_MESSAGE = 'Enter the number in international format, for example +919876543210';
const META_TOKEN = '^[A-Za-z0-9|_.-]{20,}$';

/** App-facing services. Each has separate staging and production settings, and apps can inherit or override them. */
export const SERVICE_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'postal', name: 'Postal (email)', slot: 'email', scopes: ['global', 'app'], envScoped: true, requiredBy: 'standards/EMAIL.md',
    description: 'Self-hosted email through the Postal HTTP API, with SMTP for software that cannot use the API.',
    docsUrl: 'https://docs.postalserver.io/developer/api', brand: { color: '#2B3A55', monogram: 'PO' },
    fields: [
      { key: 'apiUrl', label: 'Postal URL', type: 'url', required: true, placeholder: 'https://postal.example.com', help: 'Web address of the Postal server.', envVar: 'POSTAL_API_URL' },
      { key: 'apiKey', label: 'Server API key', type: 'secret', required: true, pattern: '^[A-Za-z0-9_-]+$', help: 'Mail server → Credentials → API.', envVar: 'POSTAL_API_KEY' },
      { key: 'fromAddress', label: 'Sender address', type: 'email', required: true, placeholder: 'no-reply@mail.example.com', help: 'Must use a verified sending domain.', envVar: 'POSTAL_FROM_ADDRESS' },
      { key: 'fromName', label: 'Sender name', type: 'text', required: true, help: 'Shown in recipients’ inboxes.', envVar: 'POSTAL_FROM_NAME' },
      { key: 'smtpHost', label: 'SMTP host', type: 'text', placeholder: 'postal.example.com', help: 'Leave blank if every sender uses the HTTP API.', envVar: 'POSTAL_SMTP_HOST' },
      { key: 'smtpPort', label: 'SMTP port', type: 'select', defaultValue: '587', options: [{ value: '587', label: '587 (STARTTLS)' }, { value: '465', label: '465 (TLS)' }, { value: '25', label: '25 (STARTTLS)' }], help: 'Postal listens on 25 by default.', envVar: 'POSTAL_SMTP_PORT' },
      { key: 'smtpUsername', label: 'SMTP username', type: 'text', help: 'From an SMTP credential in Postal.', envVar: 'POSTAL_SMTP_USERNAME' },
      { key: 'smtpPassword', label: 'SMTP password', type: 'secret', help: 'The SMTP credential key.', envVar: 'POSTAL_SMTP_PASSWORD' },
    ],
    testInputs: [{ key: 'to', label: 'Send a test email to (optional)', type: 'email', help: 'Leave blank to check credentials without sending.' }],
  },
  {
    id: 'msg91', name: 'MSG91 (SMS)', slot: 'sms', scopes: ['global', 'app'], envScoped: true,
    description: 'SMS and OTP for Indian and international numbers, with DLT-registered templates.',
    docsUrl: 'https://docs.msg91.com/', brand: { color: '#1F6FEB', monogram: 'M91' },
    fields: [
      { key: 'authKey', label: 'Auth key', type: 'secret', required: true, pattern: '^[A-Za-z0-9]{16,64}$', help: 'MSG91 dashboard → API → Auth key.', envVar: 'MSG91_AUTH_KEY' },
      { key: 'senderId', label: 'Sender ID', type: 'text', required: true, pattern: '^[A-Z]{6}$', patternMessage: 'Enter the 6-letter DLT-approved sender ID', help: 'DLT-approved header.', envVar: 'MSG91_SENDER_ID' },
      { key: 'otpTemplateId', label: 'OTP template ID', type: 'text', pattern: '^[A-Za-z0-9]{10,40}$', help: 'Template used for one-time passwords.', envVar: 'MSG91_OTP_TEMPLATE_ID' },
      { key: 'dltEntityId', label: 'DLT entity ID', type: 'text', pattern: String.raw`^\d{10,25}$`, help: 'Principal entity ID registered with the DLT platform (India).', envVar: 'MSG91_DLT_ENTITY_ID' },
    ],
    testInputs: [
      { key: 'mobile', label: 'Send a test OTP to (optional)', type: 'text', pattern: PHONE, patternMessage: PHONE_MESSAGE, help: 'Uses the OTP template. Without a number, only the account balance is checked.' },
    ],
  },
  {
    id: 'aisensy', name: 'AiSensy (WhatsApp)', slot: 'whatsapp', scopes: ['global', 'app'], envScoped: true,
    description: 'WhatsApp Business API campaigns and template messages.',
    docsUrl: 'https://wiki.aisensy.com/', brand: { color: '#00A884', monogram: 'AI' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: '^[A-Za-z0-9._-]{20,}$', help: 'AiSensy → Manage → API key.', envVar: 'AISENSY_API_KEY' },
      { key: 'campaignName', label: 'Default campaign', type: 'text', required: true, help: 'A live API campaign with an approved template.', envVar: 'AISENSY_CAMPAIGN_NAME' },
    ],
    testInputs: [
      { key: 'destination', label: 'Send a test message to (optional)', type: 'text', pattern: PHONE, patternMessage: PHONE_MESSAGE, help: 'AiSensy has no read-only check, so a real message is the only full test.' },
    ],
  },
  {
    id: 'google-maps', name: 'Google Maps Platform', slot: 'maps', scopes: ['global', 'app'], envScoped: true,
    description: 'Maps, places and geocoding. Use a restricted client key for apps and a separate server key.',
    docsUrl: 'https://developers.google.com/maps/documentation/javascript/get-api-key', brand: { color: '#4285F4', monogram: 'GM' },
    fields: [
      { key: 'clientKey', label: 'Client API key', type: 'secret', required: true, pattern: '^AIza[0-9A-Za-z_-]{35}$', patternMessage: 'Google API keys start with AIza', help: 'Restrict it to your app IDs and web domains.', envVar: 'GOOGLE_MAPS_API_KEY', public: true },
      { key: 'serverKey', label: 'Server API key', type: 'secret', pattern: '^AIza[0-9A-Za-z_-]{35}$', patternMessage: 'Google API keys start with AIza', help: 'Restrict it to the server IP. Used for the connection test when set.', envVar: 'GOOGLE_MAPS_SERVER_KEY' },
    ],
  },
  {
    id: 'google-analytics', name: 'Google Analytics 4', slot: 'analytics', scopes: ['global', 'app'], envScoped: true,
    description: 'Web and server-side events through GA4 and the Measurement Protocol.',
    docsUrl: 'https://developers.google.com/analytics/devguides/collection/protocol/ga4', brand: { color: '#E37400', monogram: 'GA' },
    fields: [
      { key: 'measurementId', label: 'Measurement ID', type: 'text', required: true, pattern: '^G-[A-Z0-9]{6,12}$', patternMessage: 'Measurement IDs look like G-ABC123DEF4', help: 'Admin → Data streams.', envVar: 'GA_MEASUREMENT_ID', public: true },
      { key: 'apiSecret', label: 'Measurement Protocol API secret', type: 'secret', pattern: '^[A-Za-z0-9_-]{10,}$', help: 'Data stream → Measurement Protocol API secrets.', envVar: 'GA_API_SECRET' },
      { key: 'propertyId', label: 'Property ID', type: 'text', pattern: String.raw`^\d{6,12}$`, help: 'Numeric property ID, for reporting.', envVar: 'GA_PROPERTY_ID' },
    ],
  },
  {
    id: 'facebook', name: 'Facebook', slot: 'facebook', scopes: ['global', 'app'], envScoped: true,
    description: 'Meta app for Facebook Login and posting to the brand Page.',
    docsUrl: 'https://developers.facebook.com/docs/development/create-an-app', brand: { color: '#0866FF', monogram: 'FB' },
    fields: [
      { key: 'appId', label: 'Meta app ID', type: 'text', required: true, pattern: String.raw`^\d{10,20}$`, help: 'developers.facebook.com → Your app.', envVar: 'META_APP_ID', public: true },
      { key: 'appSecret', label: 'App secret', type: 'secret', required: true, pattern: '^[0-9a-f]{32}$', help: 'App settings → Basic.', envVar: 'META_APP_SECRET' },
      { key: 'pageId', label: 'Page ID', type: 'text', pattern: String.raw`^\d{6,20}$`, help: 'The brand Page to post to.', envVar: 'FACEBOOK_PAGE_ID' },
      { key: 'pageAccessToken', label: 'Page access token', type: 'secret', pattern: META_TOKEN, help: 'Long-lived Page token.', envVar: 'FACEBOOK_PAGE_ACCESS_TOKEN' },
    ],
  },
  {
    id: 'instagram', name: 'Instagram', slot: 'instagram', scopes: ['global', 'app'], envScoped: true,
    description: 'Instagram professional account for publishing and insights.',
    docsUrl: 'https://developers.facebook.com/docs/instagram-platform', brand: { color: '#FF0069', monogram: 'IG' },
    fields: [
      { key: 'userId', label: 'Instagram user ID', type: 'text', pattern: String.raw`^\d{6,25}$`, help: 'Leave blank to read it from the token.', envVar: 'INSTAGRAM_USER_ID' },
      { key: 'accessToken', label: 'Access token', type: 'secret', required: true, pattern: META_TOKEN, help: 'Long-lived token with publishing permissions.', envVar: 'INSTAGRAM_ACCESS_TOKEN' },
    ],
  },
  {
    id: 'threads', name: 'Threads', slot: 'threads', scopes: ['global', 'app'], envScoped: true,
    description: 'Threads profile for publishing posts and replies.',
    docsUrl: 'https://developers.facebook.com/docs/threads', brand: { color: '#000000', monogram: 'TH' },
    fields: [
      { key: 'userId', label: 'Threads user ID', type: 'text', pattern: String.raw`^\d{6,25}$`, help: 'Leave blank to read it from the token.', envVar: 'THREADS_USER_ID' },
      { key: 'accessToken', label: 'Access token', type: 'secret', required: true, pattern: META_TOKEN, help: 'Long-lived Threads token.', envVar: 'THREADS_ACCESS_TOKEN' },
    ],
  },
  {
    id: 'linkedin', name: 'LinkedIn', slot: 'linkedin', scopes: ['global', 'app'], envScoped: true,
    description: 'Sign in with LinkedIn and posting to the company page.',
    docsUrl: 'https://learn.microsoft.com/linkedin/shared/authentication/authentication', brand: { color: '#0A66C2', monogram: 'in' },
    fields: [
      { key: 'clientId', label: 'Client ID', type: 'text', required: true, pattern: '^[A-Za-z0-9]{10,20}$', help: 'LinkedIn Developers → Auth.', envVar: 'LINKEDIN_CLIENT_ID', public: true },
      { key: 'clientSecret', label: 'Client secret', type: 'secret', required: true, help: 'LinkedIn Developers → Auth.', envVar: 'LINKEDIN_CLIENT_SECRET' },
      { key: 'accessToken', label: 'Access token', type: 'secret', help: 'Token with openid and posting scopes, for the connection test and posting.', envVar: 'LINKEDIN_ACCESS_TOKEN' },
      { key: 'organizationId', label: 'Organization ID', type: 'text', pattern: String.raw`^\d{4,15}$`, help: 'Company page ID for posts.', envVar: 'LINKEDIN_ORGANIZATION_ID' },
    ],
  },
  {
    id: 'youtube', name: 'YouTube', slot: 'youtube', scopes: ['global', 'app'], envScoped: true,
    description: 'YouTube Data API for channel data, and OAuth for video uploads.',
    docsUrl: 'https://developers.google.com/youtube/v3/getting-started', brand: { color: '#FF0000', monogram: 'YT' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: '^AIza[0-9A-Za-z_-]{35}$', patternMessage: 'Google API keys start with AIza', help: 'Google Cloud → APIs & Services → Credentials, with the YouTube Data API v3 enabled.', envVar: 'YOUTUBE_API_KEY' },
      { key: 'channelId', label: 'Channel ID', type: 'text', pattern: '^UC[A-Za-z0-9_-]{22}$', patternMessage: 'Channel IDs start with UC', help: 'YouTube Studio → Settings → Channel → Advanced settings.', envVar: 'YOUTUBE_CHANNEL_ID' },
      { key: 'clientId', label: 'OAuth client ID', type: 'text', pattern: String.raw`^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$`, help: 'For uploads: a web OAuth client.', envVar: 'YOUTUBE_CLIENT_ID' },
      { key: 'clientSecret', label: 'OAuth client secret', type: 'secret', help: 'For uploads.', envVar: 'YOUTUBE_CLIENT_SECRET' },
      { key: 'refreshToken', label: 'Refresh token', type: 'secret', help: 'For uploads: a refresh token with the youtube.upload scope for the channel’s account.', envVar: 'YOUTUBE_REFRESH_TOKEN' },
    ],
  },
  {
    id: 'x', name: 'X', slot: 'x', scopes: ['global', 'app'], envScoped: true,
    description: 'X API v2 for posts and profile lookups.',
    docsUrl: 'https://docs.x.com/fundamentals/authentication/oauth-2-0/application-only', brand: { color: '#000000', monogram: 'X' },
    fields: [
      { key: 'bearerToken', label: 'App bearer token', type: 'secret', required: true, pattern: String.raw`^\S{40,}$`, help: 'Developer Portal → your app → Keys and tokens → Bearer token.', envVar: 'X_BEARER_TOKEN' },
      { key: 'username', label: 'Account username', type: 'text', pattern: '^@?[A-Za-z0-9_]{1,15}$', placeholder: 'yourbrand', help: 'The brand account, without @.', envVar: 'X_USERNAME' },
      { key: 'clientId', label: 'OAuth 2.0 client ID', type: 'text', pattern: String.raw`^\S{10,}$`, help: 'For posting as the account.', envVar: 'X_CLIENT_ID', public: true },
      { key: 'clientSecret', label: 'OAuth 2.0 client secret', type: 'secret', help: 'For posting as the account.', envVar: 'X_CLIENT_SECRET' },
    ],
  },
];

/** Map providers. Client keys are restricted to the app's domains and app IDs, so they are safe in bundles. */
export const MAP_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'mapbox', name: 'Mapbox', slot: 'maps', scopes: ['global', 'app'], envScoped: true,
    description: 'Vector maps, search and geocoding. Use a URL-restricted public token in apps.',
    docsUrl: 'https://docs.mapbox.com/help/dive-deeper/access-tokens/', brand: { color: '#000000', monogram: 'MB' },
    fields: [
      { key: 'publicToken', label: 'Public token', type: 'text', required: true, pattern: String.raw`^pk\.[A-Za-z0-9._-]{20,}$`, patternMessage: 'Public tokens start with pk.', help: 'Account → Tokens. Restrict it to your domains.', envVar: 'MAPBOX_PUBLIC_TOKEN', public: true },
      { key: 'secretToken', label: 'Secret token', type: 'secret', pattern: String.raw`^sk\.[A-Za-z0-9._-]{20,}$`, patternMessage: 'Secret tokens start with sk.', help: 'Only for server-side APIs that need one.', envVar: 'MAPBOX_SECRET_TOKEN' },
      { key: 'styleUrl', label: 'Map style', type: 'text', defaultValue: 'mapbox://styles/mapbox/streets-v12', pattern: String.raw`^mapbox://styles/[\w-]+/[\w-]+$`, help: 'A Mapbox style URL.', envVar: 'MAPBOX_STYLE_URL', public: true },
    ],
  },
  {
    id: 'maptiler', name: 'MapTiler', slot: 'maps', scopes: ['global', 'app'], envScoped: true,
    description: 'Map tiles, styles and geocoding for MapLibre.',
    docsUrl: 'https://docs.maptiler.com/cloud/api/authentication-key/', brand: { color: '#1F2A55', monogram: 'MT' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'text', required: true, pattern: '^[A-Za-z0-9]{16,40}$', help: 'Account → API keys. Restrict it to your domains.', envVar: 'MAPTILER_API_KEY', public: true },
      { key: 'mapStyle', label: 'Map style', type: 'text', defaultValue: 'streets-v2', pattern: '^[a-z0-9-]{2,40}$', help: 'A MapTiler style ID.', envVar: 'MAPTILER_MAP_STYLE', public: true },
    ],
  },
  {
    id: 'here', name: 'HERE', slot: 'maps', scopes: ['global', 'app'], envScoped: true,
    description: 'HERE geocoding, search and routing.',
    docsUrl: 'https://www.here.com/docs/bundle/identity-and-access-management-developer-guide/page/topics/plat-using-apikeys.html', brand: { color: '#00AFAA', monogram: 'HE' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: '^[A-Za-z0-9_-]{30,}$', help: 'HERE platform → Access manager → Apps → API keys.', envVar: 'HERE_API_KEY' },
    ],
  },
  {
    id: 'tomtom', name: 'TomTom', slot: 'maps', scopes: ['global', 'app'], envScoped: true,
    description: 'TomTom maps, search and routing.',
    docsUrl: 'https://developer.tomtom.com/platform/documentation/dashboard/api-key-management', brand: { color: '#DF1B12', monogram: 'TT' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'text', required: true, pattern: '^[A-Za-z0-9]{32}$', help: 'Developer dashboard → Keys. Restrict it to your domains.', envVar: 'TOMTOM_API_KEY', public: true },
    ],
  },
];
