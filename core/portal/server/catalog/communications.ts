import type { FieldSpec, IntegrationDef } from './types.ts';

const PHONE = String.raw`^\+[1-9]\d{7,14}$`;
const PHONE_MESSAGE = 'Enter the number in international format, for example +919876543210';
const HOST = String.raw`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`;
const TO_EMAIL: FieldSpec[] = [{ key: 'to', label: 'Send a test email to (optional)', type: 'email', help: 'Leave blank to check the credentials without sending.' }];

/** Sender address and name, named after the provider (POSTMARK_FROM_ADDRESS, …). */
function sender(prefix: string): FieldSpec[] {
  return [
    { key: 'fromAddress', label: 'Sender address', type: 'email', required: true, placeholder: 'no-reply@mail.example.com', help: 'Must use a domain verified with the provider.', envVar: `${prefix}_FROM_ADDRESS` },
    { key: 'fromName', label: 'Sender name', type: 'text', help: 'Shown in recipients’ inboxes.', envVar: `${prefix}_FROM_NAME` },
  ];
}

/** Team chat accounts (shared by every app) and the email, SMS, WhatsApp and call providers apps send through. */
export const COMMUNICATION_INTEGRATIONS: IntegrationDef[] = [
  {
    id: 'discord', name: 'Discord', slot: 'chat', scopes: ['global'], envScoped: false,
    description: 'A bot that posts create, build and release updates to a Discord channel.',
    docsUrl: 'https://discord.com/developers/docs/topics/oauth2#bot-users', brand: { color: '#5865F2', monogram: 'DC' },
    fields: [
      { key: 'botToken', label: 'Bot token', type: 'secret', required: true, pattern: '^[A-Za-z0-9_.-]{50,}$', help: 'Developer Portal → your application → Bot → Reset token.' },
      { key: 'defaultChannelId', label: 'Default channel ID', type: 'text', pattern: String.raw`^\d{17,20}$`, placeholder: '123456789012345678', help: 'Right-click the channel → Copy channel ID (developer mode on). The bot must be in the server.' },
    ],
  },
  {
    id: 'telegram', name: 'Telegram', slot: 'chat', scopes: ['global'], envScoped: false,
    description: 'A bot that posts create, build and release updates to a Telegram group or channel.',
    docsUrl: 'https://core.telegram.org/bots/features#botfather', brand: { color: '#26A5E4', monogram: 'TG' },
    fields: [
      { key: 'botToken', label: 'Bot token', type: 'secret', required: true, pattern: String.raw`^\d{6,12}:[A-Za-z0-9_-]{30,}$`, patternMessage: 'Bot tokens look like 123456789:AA…', help: 'From @BotFather → /newbot or /token.' },
      { key: 'defaultChatId', label: 'Default chat ID', type: 'text', pattern: String.raw`^(-?\d{5,20}|@[A-Za-z0-9_]{5,32})$`, patternMessage: 'Enter a numeric chat ID such as -1001234567890, or @channelname', help: 'Group or channel the bot posts to; add the bot to it first.' },
    ],
  },
  {
    id: 'smtp', name: 'SMTP (custom)', slot: 'email', scopes: ['global', 'app'], envScoped: true,
    description: 'Any mail server that accepts authenticated SMTP with STARTTLS or TLS.',
    docsUrl: 'https://www.rfc-editor.org/rfc/rfc6409', brand: { color: '#475467', monogram: 'SM' },
    fields: [
      { key: 'host', label: 'SMTP host', type: 'text', required: true, pattern: HOST, placeholder: 'smtp.example.com', help: 'Mail submission server.', envVar: 'SMTP_HOST' },
      { key: 'port', label: 'Port', type: 'select', required: true, defaultValue: '587', options: [{ value: '587', label: '587 (STARTTLS)' }, { value: '465', label: '465 (TLS)' }, { value: '2525', label: '2525 (STARTTLS)' }, { value: '25', label: '25 (STARTTLS)' }], help: 'Credentials are never sent before TLS.', envVar: 'SMTP_PORT' },
      { key: 'username', label: 'Username', type: 'text', required: true, help: 'Usually the mailbox address.', envVar: 'SMTP_USERNAME' },
      { key: 'password', label: 'Password', type: 'secret', required: true, help: 'The mailbox or SMTP credential password.', envVar: 'SMTP_PASSWORD' },
      ...sender('SMTP'),
    ],
  },
  {
    id: 'gmail', name: 'Gmail (SMTP)', slot: 'email', scopes: ['global', 'app'], envScoped: true,
    description: 'Send through a Gmail or Google Workspace mailbox over SMTP with an app password.',
    docsUrl: 'https://support.google.com/accounts/answer/185833', brand: { color: '#EA4335', monogram: 'GM' },
    fields: [
      { key: 'address', label: 'Gmail address', type: 'email', required: true, placeholder: 'team@example.com', help: 'The mailbox that sends; also the SMTP username.', envVar: 'GMAIL_ADDRESS' },
      { key: 'appPassword', label: 'App password', type: 'secret', required: true, pattern: '^([a-z]{4} ?){3}[a-z]{4}$', patternMessage: 'Paste the 16-letter app password', help: 'Google Account → Security → 2-Step Verification → App passwords.', envVar: 'GMAIL_APP_PASSWORD' },
      { key: 'fromName', label: 'Sender name', type: 'text', help: 'Shown in recipients’ inboxes.', envVar: 'GMAIL_FROM_NAME' },
    ],
  },
  {
    id: 'sendgrid', name: 'SendGrid', slot: 'email', scopes: ['global', 'app'], envScoped: true,
    description: 'Twilio SendGrid Mail Send API.',
    docsUrl: 'https://www.twilio.com/docs/sendgrid/ui/account-and-settings/api-keys', brand: { color: '#1A82E2', monogram: 'SG' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: String.raw`^SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}$`, patternMessage: 'SendGrid keys start with SG.', help: 'Settings → API Keys, with Mail Send access.', envVar: 'SENDGRID_API_KEY' },
      { key: 'region', label: 'Region', type: 'select', required: true, defaultValue: 'global', options: [{ value: 'global', label: 'Global (api.sendgrid.com)' }, { value: 'eu', label: 'EU (api.eu.sendgrid.com)' }], help: 'EU subusers use the EU host.', envVar: 'SENDGRID_REGION' },
      ...sender('SENDGRID'),
    ],
    testInputs: TO_EMAIL,
  },
  {
    id: 'resend', name: 'Resend', slot: 'email', scopes: ['global', 'app'], envScoped: true,
    description: 'Email API for developers, with verified sending domains.',
    docsUrl: 'https://resend.com/docs/dashboard/api-keys/introduction', brand: { color: '#000000', monogram: 'RS' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: '^re_[A-Za-z0-9_]{16,}$', patternMessage: 'Resend keys start with re_', help: 'API Keys → Create (full access lets the test list domains).', envVar: 'RESEND_API_KEY' },
      ...sender('RESEND'),
    ],
    testInputs: TO_EMAIL,
  },
  {
    id: 'mailgun', name: 'Mailgun', slot: 'email', scopes: ['global', 'app'], envScoped: true,
    description: 'Mailgun sending API for a verified domain.',
    docsUrl: 'https://documentation.mailgun.com/docs/mailgun/api-reference/authentication', brand: { color: '#F06B66', monogram: 'MG' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: '^[A-Za-z0-9-]{30,}$', help: 'API Security → Mailgun API keys, or a domain sending key.', envVar: 'MAILGUN_API_KEY' },
      { key: 'domain', label: 'Sending domain', type: 'text', required: true, pattern: HOST, placeholder: 'mg.example.com', help: 'Sending → Domains.', envVar: 'MAILGUN_DOMAIN' },
      { key: 'region', label: 'Region', type: 'select', required: true, defaultValue: 'us', options: [{ value: 'us', label: 'US (api.mailgun.net)' }, { value: 'eu', label: 'EU (api.eu.mailgun.net)' }], help: 'Where the domain was created.', envVar: 'MAILGUN_REGION' },
      ...sender('MAILGUN'),
    ],
    testInputs: TO_EMAIL,
  },
  {
    id: 'brevo', name: 'Brevo', slot: 'email', scopes: ['global', 'app'], envScoped: true,
    description: 'Brevo (formerly Sendinblue) transactional email API.',
    docsUrl: 'https://developers.brevo.com/docs/getting-started', brand: { color: '#0B996E', monogram: 'BR' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: '^xkeysib-[A-Za-z0-9-]{20,}$', patternMessage: 'Brevo API keys start with xkeysib-', help: 'SMTP & API → API keys.', envVar: 'BREVO_API_KEY' },
      ...sender('BREVO'),
    ],
    testInputs: TO_EMAIL,
  },
  {
    id: 'postmark', name: 'Postmark', slot: 'email', scopes: ['global', 'app'], envScoped: true,
    description: 'Postmark transactional message streams.',
    docsUrl: 'https://postmarkapp.com/developer/api/overview#authentication', brand: { color: '#FFDE00', monogram: 'PM' },
    fields: [
      { key: 'serverToken', label: 'Server API token', type: 'secret', required: true, pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$', patternMessage: 'Paste the server token (a UUID)', help: 'Servers → your server → API Tokens.', envVar: 'POSTMARK_SERVER_TOKEN' },
      { key: 'messageStream', label: 'Message stream', type: 'text', defaultValue: 'outbound', pattern: '^[a-z0-9-]{1,30}$', help: 'outbound for transactional mail.', envVar: 'POSTMARK_MESSAGE_STREAM' },
      ...sender('POSTMARK'),
    ],
    testInputs: TO_EMAIL,
  },
  {
    id: 'twilio-sms', name: 'Twilio SMS', slot: 'sms', scopes: ['global', 'app'], envScoped: true,
    description: 'SMS through Twilio Programmable Messaging.',
    docsUrl: 'https://www.twilio.com/docs/messaging/api/message-resource', brand: { color: '#F22F46', monogram: 'TW' },
    fields: [
      { key: 'accountSid', label: 'Account SID', type: 'text', required: true, pattern: '^AC[0-9a-f]{32}$', patternMessage: 'Account SIDs start with AC', help: 'Console → Account info.', envVar: 'TWILIO_SMS_ACCOUNT_SID' },
      { key: 'authToken', label: 'Auth token', type: 'secret', required: true, pattern: '^[0-9a-f]{32}$', help: 'Console → Account info.', envVar: 'TWILIO_SMS_AUTH_TOKEN' },
      { key: 'from', label: 'Sender', type: 'text', required: true, pattern: String.raw`^(\+[1-9]\d{7,14}|MG[0-9a-f]{32})$`, patternMessage: 'Enter a Twilio number (+…) or a Messaging Service SID (MG…)', help: 'A Twilio number or Messaging Service.', envVar: 'TWILIO_SMS_FROM' },
    ],
  },
  {
    id: 'fast2sms', name: 'Fast2SMS', slot: 'sms', scopes: ['global', 'app'], envScoped: true,
    description: 'DLT SMS and OTP for Indian numbers.',
    docsUrl: 'https://docs.fast2sms.com/reference/dlt-sms-single', brand: { color: '#FF6B00', monogram: 'F2' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: '^[A-Za-z0-9]{40,100}$', help: 'Dev API → API key.', envVar: 'FAST2SMS_API_KEY' },
      { key: 'senderId', label: 'Sender ID', type: 'text', pattern: '^[A-Z]{6}$', patternMessage: 'Enter the 6-letter DLT-approved sender ID', help: 'DLT-approved header.', envVar: 'FAST2SMS_SENDER_ID' },
      { key: 'messageId', label: 'DLT message ID', type: 'text', pattern: String.raw`^\d{1,12}$`, help: 'The message ID Fast2SMS gives an approved DLT template.', envVar: 'FAST2SMS_MESSAGE_ID' },
    ],
  },
  {
    id: 'meta-whatsapp', name: 'WhatsApp Cloud API (Meta)', slot: 'whatsapp', scopes: ['global', 'app'], envScoped: true,
    description: 'WhatsApp Business Platform direct from Meta, with approved templates.',
    docsUrl: 'https://developers.facebook.com/docs/whatsapp/cloud-api/get-started', brand: { color: '#25D366', monogram: 'WA' },
    fields: [
      { key: 'accessToken', label: 'Access token', type: 'secret', required: true, pattern: '^[A-Za-z0-9]{50,}$', help: 'A system user token with whatsapp_business_messaging.', envVar: 'WHATSAPP_ACCESS_TOKEN' },
      { key: 'phoneNumberId', label: 'Phone number ID', type: 'text', required: true, pattern: String.raw`^\d{10,20}$`, help: 'WhatsApp Manager → Phone numbers (the ID, not the number).', envVar: 'WHATSAPP_PHONE_NUMBER_ID' },
      { key: 'businessAccountId', label: 'WhatsApp Business Account ID', type: 'text', pattern: String.raw`^\d{10,20}$`, help: 'Needed to manage templates.', envVar: 'WHATSAPP_BUSINESS_ACCOUNT_ID' },
      { key: 'apiVersion', label: 'Graph API version', type: 'text', required: true, defaultValue: 'v27.0', pattern: String.raw`^v\d{1,2}\.0$`, help: 'For example v27.0.', envVar: 'WHATSAPP_API_VERSION' },
    ],
  },
  {
    id: 'wapi', name: 'Wapi', slot: 'whatsapp', scopes: ['global', 'app'], envScoped: true,
    description: 'WhatsApp messages through a Wapi account.',
    docsUrl: 'https://wapi.in/', brand: { color: '#128C7E', monogram: 'WP' },
    fields: [
      { key: 'apiUrl', label: 'API address', type: 'url', required: true, placeholder: 'https://api.example.com', help: 'The API base address shown in your Wapi dashboard.', envVar: 'WAPI_API_URL' },
      { key: 'apiKey', label: 'API key', type: 'secret', required: true, pattern: String.raw`^\S{16,}$`, help: 'Wapi dashboard → API keys.', envVar: 'WAPI_API_KEY' },
      { key: 'instanceId', label: 'Instance or number ID', type: 'text', pattern: '^[A-Za-z0-9_-]{2,64}$', help: 'The connected WhatsApp number to send from, if your account has several.', envVar: 'WAPI_INSTANCE_ID' },
    ],
  },
  {
    id: 'wati', name: 'WATI', slot: 'whatsapp', scopes: ['global', 'app'], envScoped: true,
    description: 'WhatsApp Business API through WATI, with template messages.',
    docsUrl: 'https://docs.wati.io/reference/introduction', brand: { color: '#22C35E', monogram: 'WT' },
    fields: [
      { key: 'apiUrl', label: 'API endpoint', type: 'url', required: true, placeholder: 'https://live-mt-server.wati.io/123456', help: 'WATI → API Docs → API endpoint (includes your tenant ID).', envVar: 'WATI_API_URL' },
      { key: 'apiToken', label: 'Access token', type: 'secret', required: true, pattern: String.raw`^(Bearer )?[A-Za-z0-9._-]{20,}$`, help: 'WATI → API Docs → Access token.', envVar: 'WATI_API_TOKEN' },
    ],
  },
  {
    id: 'vobiz', name: 'Vobiz', slot: 'voice', scopes: ['global', 'app'], envScoped: true,
    description: 'Cloud telephony for Indian numbers: outbound calls and call flows.',
    docsUrl: 'https://www.vobiz.ai/docs/call/make-call', brand: { color: '#6D28D9', monogram: 'VB' },
    fields: [
      { key: 'authId', label: 'Auth ID', type: 'text', required: true, pattern: '^[A-Za-z0-9_-]{6,64}$', help: 'Vobiz console → API credentials.', envVar: 'VOBIZ_AUTH_ID' },
      { key: 'authToken', label: 'Auth token', type: 'secret', required: true, pattern: '^[A-Za-z0-9_-]{16,}$', help: 'Vobiz console → API credentials.', envVar: 'VOBIZ_AUTH_TOKEN' },
      { key: 'from', label: 'Caller number', type: 'text', pattern: PHONE, patternMessage: PHONE_MESSAGE, help: 'A Vobiz number on the account.', envVar: 'VOBIZ_FROM' },
    ],
  },
  {
    id: 'twilio-voice', name: 'Twilio Voice', slot: 'voice', scopes: ['global', 'app'], envScoped: true,
    description: 'Outbound calls and call flows through Twilio Programmable Voice.',
    docsUrl: 'https://www.twilio.com/docs/voice/api/call-resource', brand: { color: '#F22F46', monogram: 'TV' },
    fields: [
      { key: 'accountSid', label: 'Account SID', type: 'text', required: true, pattern: '^AC[0-9a-f]{32}$', patternMessage: 'Account SIDs start with AC', help: 'Console → Account info.', envVar: 'TWILIO_VOICE_ACCOUNT_SID' },
      { key: 'authToken', label: 'Auth token', type: 'secret', required: true, pattern: '^[0-9a-f]{32}$', help: 'Console → Account info.', envVar: 'TWILIO_VOICE_AUTH_TOKEN' },
      { key: 'from', label: 'Caller number', type: 'text', required: true, pattern: PHONE, patternMessage: PHONE_MESSAGE, help: 'A voice-capable Twilio number.', envVar: 'TWILIO_VOICE_FROM' },
    ],
  },
  {
    id: 'exotel', name: 'Exotel', slot: 'voice', scopes: ['global', 'app'], envScoped: true,
    description: 'Cloud telephony: click-to-call through an ExoPhone.',
    docsUrl: 'https://developer.exotel.com/api/make-a-call-api', brand: { color: '#E3262E', monogram: 'EX' },
    fields: [
      { key: 'apiKey', label: 'API key', type: 'text', required: true, pattern: '^[A-Za-z0-9]{10,80}$', help: 'Exotel dashboard → API settings.', envVar: 'EXOTEL_API_KEY' },
      { key: 'apiToken', label: 'API token', type: 'secret', required: true, pattern: '^[A-Za-z0-9]{10,80}$', help: 'Exotel dashboard → API settings.', envVar: 'EXOTEL_API_TOKEN' },
      { key: 'accountSid', label: 'Account SID', type: 'text', required: true, pattern: '^[A-Za-z0-9_-]{3,64}$', help: 'Exotel dashboard → API settings.', envVar: 'EXOTEL_ACCOUNT_SID' },
      { key: 'apiHost', label: 'Cluster', type: 'select', required: true, defaultValue: 'api.exotel.com', options: [{ value: 'api.exotel.com', label: 'Singapore (api.exotel.com)' }, { value: 'api.in.exotel.com', label: 'Mumbai (api.in.exotel.com)' }], help: 'Shown next to the API key in the dashboard.', envVar: 'EXOTEL_API_HOST' },
      { key: 'callerId', label: 'ExoPhone', type: 'text', pattern: String.raw`^\+?\d{8,15}$`, help: 'The virtual number calls come from.', envVar: 'EXOTEL_CALLER_ID' },
    ],
  },
];
