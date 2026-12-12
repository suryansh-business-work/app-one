import type { IntegrationDef } from './types.ts';

const PHONE = String.raw`^\+?[1-9]\d{7,14}$`;
const PHONE_MESSAGE = 'Enter the number in international format, for example +919876543210';
const META_TOKEN = '^[A-Za-z0-9|_.-]{20,}$';

/** App-facing services. Each has separate staging and production settings, and apps can inherit or override them. */
export const SERVICE_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'postal', name: 'Postal (email)', category: 'Email and messaging', scopes: ['global', 'app'], envScoped: true, requiredBy: 'standards/EMAIL.md',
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
    id: 'msg91', name: 'MSG91 (SMS)', category: 'Email and messaging', scopes: ['global', 'app'], envScoped: true,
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
    id: 'aisensy', name: 'AiSensy (WhatsApp)', category: 'Email and messaging', scopes: ['global', 'app'], envScoped: true,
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
    id: 'google-maps', name: 'Google Maps Platform', category: 'Maps and analytics', scopes: ['global', 'app'], envScoped: true,
    description: 'Maps, places and geocoding. Use a restricted client key for apps and a separate server key.',
    docsUrl: 'https://developers.google.com/maps/documentation/javascript/get-api-key', brand: { color: '#4285F4', monogram: 'GM' },
    fields: [
      { key: 'clientKey', label: 'Client API key', type: 'secret', required: true, pattern: '^AIza[0-9A-Za-z_-]{35}$', patternMessage: 'Google API keys start with AIza', help: 'Restrict it to your app IDs and web domains.', envVar: 'GOOGLE_MAPS_API_KEY', public: true },
      { key: 'serverKey', label: 'Server API key', type: 'secret', pattern: '^AIza[0-9A-Za-z_-]{35}$', patternMessage: 'Google API keys start with AIza', help: 'Restrict it to the server IP. Used for the connection test when set.', envVar: 'GOOGLE_MAPS_SERVER_KEY' },
    ],
  },
  {
    id: 'google-analytics', name: 'Google Analytics 4', category: 'Maps and analytics', scopes: ['global', 'app'], envScoped: true,
    description: 'Web and server-side events through GA4 and the Measurement Protocol.',
    docsUrl: 'https://developers.google.com/analytics/devguides/collection/protocol/ga4', brand: { color: '#E37400', monogram: 'GA' },
    fields: [
      { key: 'measurementId', label: 'Measurement ID', type: 'text', required: true, pattern: '^G-[A-Z0-9]{6,12}$', patternMessage: 'Measurement IDs look like G-ABC123DEF4', help: 'Admin → Data streams.', envVar: 'GA_MEASUREMENT_ID', public: true },
      { key: 'apiSecret', label: 'Measurement Protocol API secret', type: 'secret', pattern: '^[A-Za-z0-9_-]{10,}$', help: 'Data stream → Measurement Protocol API secrets.', envVar: 'GA_API_SECRET' },
      { key: 'propertyId', label: 'Property ID', type: 'text', pattern: String.raw`^\d{6,12}$`, help: 'Numeric property ID, for reporting.', envVar: 'GA_PROPERTY_ID' },
    ],
  },
  {
    id: 'facebook', name: 'Facebook', category: 'Social media', scopes: ['global', 'app'], envScoped: true,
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
    id: 'instagram', name: 'Instagram', category: 'Social media', scopes: ['global', 'app'], envScoped: true,
    description: 'Instagram professional account for publishing and insights.',
    docsUrl: 'https://developers.facebook.com/docs/instagram-platform', brand: { color: '#FF0069', monogram: 'IG' },
    fields: [
      { key: 'userId', label: 'Instagram user ID', type: 'text', pattern: String.raw`^\d{6,25}$`, help: 'Leave blank to read it from the token.', envVar: 'INSTAGRAM_USER_ID' },
      { key: 'accessToken', label: 'Access token', type: 'secret', required: true, pattern: META_TOKEN, help: 'Long-lived token with publishing permissions.', envVar: 'INSTAGRAM_ACCESS_TOKEN' },
    ],
  },
  {
    id: 'threads', name: 'Threads', category: 'Social media', scopes: ['global', 'app'], envScoped: true,
    description: 'Threads profile for publishing posts and replies.',
    docsUrl: 'https://developers.facebook.com/docs/threads', brand: { color: '#000000', monogram: 'TH' },
    fields: [
      { key: 'userId', label: 'Threads user ID', type: 'text', pattern: String.raw`^\d{6,25}$`, help: 'Leave blank to read it from the token.', envVar: 'THREADS_USER_ID' },
      { key: 'accessToken', label: 'Access token', type: 'secret', required: true, pattern: META_TOKEN, help: 'Long-lived Threads token.', envVar: 'THREADS_ACCESS_TOKEN' },
    ],
  },
  {
    id: 'linkedin', name: 'LinkedIn', category: 'Social media', scopes: ['global', 'app'], envScoped: true,
    description: 'Sign in with LinkedIn and posting to the company page.',
    docsUrl: 'https://learn.microsoft.com/linkedin/shared/authentication/authentication', brand: { color: '#0A66C2', monogram: 'in' },
    fields: [
      { key: 'clientId', label: 'Client ID', type: 'text', required: true, pattern: '^[A-Za-z0-9]{10,20}$', help: 'LinkedIn Developers → Auth.', envVar: 'LINKEDIN_CLIENT_ID', public: true },
      { key: 'clientSecret', label: 'Client secret', type: 'secret', required: true, help: 'LinkedIn Developers → Auth.', envVar: 'LINKEDIN_CLIENT_SECRET' },
      { key: 'accessToken', label: 'Access token', type: 'secret', help: 'Token with openid and posting scopes, for the connection test and posting.', envVar: 'LINKEDIN_ACCESS_TOKEN' },
      { key: 'organizationId', label: 'Organization ID', type: 'text', pattern: String.raw`^\d{4,15}$`, help: 'Company page ID for posts.', envVar: 'LINKEDIN_ORGANIZATION_ID' },
    ],
  },
];
