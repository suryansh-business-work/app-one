// The tools and services behind a typical DashApp build, grouped by job. Read by src/pages/tech-stacks.astro.
// Every tool has a real logo: `icon` is a simple-icons export name, `logo` a file in public/logos for brands simple-icons does not carry.

/** Who pays for a tool: a vendor account in the client's name, free software, or software we run on the client's server. */
export type Billing = 'vendor' | 'free' | 'self';

export interface Tool {
  name: string;
  does: string;
  billing: Billing;
  icon?: string;
  /** File in public/logos (the official mark, taken from the brand's own site or repo). */
  logo?: string;
  /** Id of the group inside the category, when the category has groups. */
  group?: string;
}

export interface Group {
  id: string;
  name: string;
  job: string;
}

export interface Category {
  id: string;
  name: string;
  job: string;
  /** Sub-sections, in order. Every tool of a grouped category names one. */
  groups?: Group[];
  /** Other tools we use for this job when an app needs them, shown on the "and many more" tile. */
  more: string[];
  tools: Tool[];
}

export const billingLabel: Record<Billing, string> = {
  vendor: 'Your account, your invoice',
  free: 'Free / open source',
  self: 'Self-hosted on your server',
};

export const categories: Category[] = [
  {
    id: 'hosting',
    name: 'Deployment & hosting',
    job: 'The server, every portal, website and worker run as containers on one VPS.',
    more: ['AWS', 'Google Cloud', 'DigitalOcean', 'Kubernetes'],
    tools: [
      { name: 'Docker + Compose', does: 'Every service ships as a container', billing: 'free', icon: 'siDocker' },
      { name: 'Docker Hub', does: 'Stores the built images', billing: 'vendor', icon: 'siDocker' },
      { name: 'KVM8 VPS', does: '8 cores, 32 GB RAM, runs the whole stack', billing: 'vendor', icon: 'siHostinger' },
      { name: 'Nginx', does: 'Reverse proxy in front of every app', billing: 'free', icon: 'siNginx' },
      { name: 'Certbot', does: "Free TLS certificates from Let's Encrypt", billing: 'free', icon: 'siLetsencrypt' },
      { name: 'Terraform', does: 'Server and DNS defined as code', billing: 'free', icon: 'siTerraform' },
    ],
  },
  {
    id: 'cicd',
    name: 'CI/CD',
    job: 'Test, lint, build and deploy on every push, plus Android and iOS builds.',
    more: ['GitLab CI', 'Snyk', 'Dependabot', 'Lighthouse CI'],
    tools: [
      { name: 'GitHub Actions', does: '22 workflows: CI, deploy, e2e, coverage, Sonar, merge-ready, promotion gate, app builds', billing: 'vendor', icon: 'siGithubactions' },
      { name: 'Codecov', does: 'Test coverage on every pull request', billing: 'vendor', icon: 'siCodecov' },
      { name: 'SonarQube', does: 'Code quality and security checks', billing: 'vendor', icon: 'siSonarqubeserver' },
    ],
  },
  {
    id: 'releases',
    name: 'App releases',
    job: 'Member, CRM and venue apps for Android and iOS.',
    more: ['Fastlane', 'Firebase App Distribution', 'TestFlight groups'],
    tools: [
      { name: 'Expo EAS', does: 'Cloud builds and over-the-air updates', billing: 'vendor', icon: 'siExpo' },
      { name: 'Google Play', does: 'Android store listing and releases', billing: 'vendor', icon: 'siGoogleplay' },
      { name: 'App Store Connect', does: 'iOS store listing, TestFlight and releases', billing: 'vendor', icon: 'siAppstore' },
    ],
  },
  {
    id: 'comms',
    name: 'Communications',
    job: 'Every way an app reaches people: calls, SMS and OTP, WhatsApp, email and team alerts.',
    groups: [
      { id: 'calling', name: 'Calling', job: 'CRM calls, real-time AI calls and staff calls' },
      { id: 'sms', name: 'SMS & OTP', job: 'Phone OTP and SMS' },
      { id: 'whatsapp', name: 'WhatsApp', job: 'Campaigns, OTP, CRM chats and automation' },
      { id: 'email', name: 'Email', job: 'Transactional mail and address checks' },
      { id: 'alerts', name: 'Alerts', job: 'Support, finance and build alerts for the team' },
    ],
    more: ['Exotel', 'Plivo', 'Gupshup', 'Meta Cloud API', 'Amazon SES', 'Microsoft Teams'],
    tools: [
      { group: 'calling', name: 'Twilio Voice', does: 'Voice calls and numbers', billing: 'vendor', logo: 'twilio.svg' },
      { group: 'calling', name: 'Vobiz', does: 'Indian telephony for real-time AI calls', billing: 'vendor', logo: 'vobiz.svg' },
      { group: 'calling', name: 'TURN relay', does: 'Keeps in-app calls connected behind strict networks', billing: 'self', icon: 'siWebrtc' },
      { group: 'sms', name: 'MSG91', does: 'OTP and transactional SMS in India', billing: 'vendor', logo: 'msg91.svg' },
      { group: 'sms', name: 'Twilio SMS', does: 'SMS fallback and international numbers', billing: 'vendor', logo: 'twilio.svg' },
      { group: 'whatsapp', name: 'AiSensy (WhatsApp API)', does: 'Approved templates and campaigns on the official WhatsApp Business API', billing: 'vendor', logo: 'aisensy.png' },
      { group: 'whatsapp', name: 'OpenWA gateway', does: 'Our own WhatsApp gateway built on Baileys', billing: 'self', icon: 'siWhatsapp' },
      { group: 'email', name: 'Google Workspace SMTP', does: 'Sends transactional mail from your domain', billing: 'vendor', icon: 'siGmail' },
      { group: 'email', name: 'Reacher', does: 'Checks an address is real before we mail it', billing: 'self', logo: 'reacher.png' },
      { group: 'alerts', name: 'Slack', does: 'Alerts for support, finance and builds', billing: 'vendor', logo: 'slack.svg' },
    ],
  },
  {
    id: 'auth',
    name: 'Authentication',
    job: 'Sign-in for users and staff: our own login, social and phone sign-in, and one login across portals.',
    groups: [
      { id: 'auth-custom', name: 'Custom', job: 'Our own login and sessions' },
      { id: 'auth-oauth', name: 'OAuth', job: 'Sign in with an account people already have' },
      { id: 'auth-sso', name: 'SSO', job: 'One staff login across every portal' },
    ],
    more: ['Passkeys', 'Microsoft login', 'Okta', 'Keycloak'],
    tools: [
      { group: 'auth-custom', name: 'Custom JWT', does: 'jsonwebtoken + bcryptjs, sessions we own', billing: 'free', icon: 'siJsonwebtokens' },
      { group: 'auth-custom', name: 'Phone OTP', does: 'Sign in with a code by SMS', billing: 'vendor', logo: 'otp.svg' },
      { group: 'auth-custom', name: 'WhatsApp OTP', does: 'Sign in with a code on WhatsApp', billing: 'vendor', icon: 'siWhatsapp' },
      { group: 'auth-oauth', name: 'Google OAuth', does: 'Sign in with Google', billing: 'free', icon: 'siGoogle' },
      { group: 'auth-oauth', name: 'Sign in with Apple', does: 'Required on iOS when other social logins exist', billing: 'free', icon: 'siApple' },
      { group: 'auth-oauth', name: 'Truecaller', does: 'One-tap verified phone sign-in', billing: 'vendor', logo: 'truecaller.png' },
      { group: 'auth-sso', name: 'Portal SSO', does: 'Staff sign in once and move between every portal', billing: 'self', logo: 'sso.svg' },
      { group: 'auth-sso', name: 'Portal Security Verification', does: 'Extra check before staff open a portal', billing: 'self', logo: 'psv.svg' },
    ],
  },
  {
    id: 'kyc',
    name: 'KYC',
    job: 'Aadhaar, PAN and bank account verification.',
    more: ['DigiLocker', 'IDfy', 'Signzy'],
    tools: [
      { name: 'Sandbox.co.in', does: 'Aadhaar and PAN checks', billing: 'vendor', logo: 'sandbox.png' },
      { name: 'Cashfree Secure ID', does: 'Bank account and identity verification', billing: 'vendor', logo: 'cashfree.png' },
      { name: 'Surepass', does: 'Backup KYC provider', billing: 'vendor', logo: 'surepass.png' },
    ],
  },
  {
    id: 'payments',
    name: 'Payments & shipping',
    job: 'Payments, refunds and ecommerce shipping.',
    more: ['Stripe', 'PayU', 'Cashfree Payments', 'Delhivery'],
    tools: [
      { name: 'Razorpay', does: 'Payments, refunds and payouts', billing: 'vendor', icon: 'siRazorpay' },
      { name: 'Shiprocket', does: 'Courier booking and tracking', billing: 'vendor', logo: 'shiprocket.png' },
    ],
  },
  {
    id: 'data',
    name: 'Database, cache & queue',
    job: 'Data, caching, background jobs and AI search.',
    more: ['PostgreSQL', 'Elasticsearch', 'ClickHouse', 'Kafka'],
    tools: [
      { name: 'MongoDB', does: 'Main database, self-hosted', billing: 'self', icon: 'siMongodb' },
      { name: 'Redis', does: 'Cache and the BullMQ job queue', billing: 'self', icon: 'siRedis' },
      { name: 'BullMQ', does: 'Background jobs and retries', billing: 'free', logo: 'bullmq.png' },
      { name: 'Qdrant', does: 'Vector database for AI search', billing: 'self', icon: 'siQdrant' },
      { name: 'Redis Commander', does: 'Admin view of the cache and queues', billing: 'self', icon: 'siRedis' },
    ],
  },
  {
    id: 'backend',
    name: 'Backend',
    job: 'The API and everything real-time.',
    more: ['Rust + Axum', 'NestJS', 'tRPC', 'WebRTC'],
    tools: [
      { name: 'Node.js', does: 'Server runtime', billing: 'free', icon: 'siNodedotjs' },
      { name: 'Express', does: 'HTTP server', billing: 'free', icon: 'siExpress' },
      { name: 'Apollo GraphQL', does: 'The GraphQL API', billing: 'free', icon: 'siApollographql' },
      { name: 'Mongoose', does: 'Models and validation for MongoDB', billing: 'free', icon: 'siMongoose' },
      { name: 'Socket.IO', does: 'Live updates in apps and portals', billing: 'free', icon: 'siSocketdotio' },
      { name: 'MQTT', does: 'Lightweight real-time messaging', billing: 'free', icon: 'siMqtt' },
      { name: 'GraphQL Codegen', does: 'Typed API clients from the schema', billing: 'free', icon: 'siGraphql' },
    ],
  },
  {
    id: 'frontend',
    name: 'Frontend',
    job: 'Every screen and form.',
    more: ['Next.js', 'Kotlin Multiplatform', 'Tailwind', 'Svelte'],
    tools: [
      { name: 'React', does: 'Mobile web and portals', billing: 'free', icon: 'siReact' },
      { name: 'Vite', does: 'Fast builds for web apps', billing: 'free', icon: 'siVite' },
      { name: 'MUI', does: 'Component library for portals', billing: 'free', icon: 'siMui' },
      { name: 'React Native + Expo', does: 'Native Android and iOS apps', billing: 'free', icon: 'siExpo' },
      { name: 'Tamagui', does: 'Shared UI kit for the native apps', billing: 'free', logo: 'tamagui.svg' },
      { name: 'Astro', does: 'Fast marketing websites', billing: 'free', icon: 'siAstro' },
      { name: 'React Hook Form', does: 'Forms', billing: 'free', icon: 'siReacthookform' },
      { name: 'Zod', does: 'Form and API validation', billing: 'free', icon: 'siZod' },
    ],
  },
  {
    id: 'design',
    name: 'UI & UX design',
    job: 'Research, flows, screens and a design system, checked for speed and accessibility before release.',
    more: ['Framer', 'Penpot', 'Hotjar', 'Maze user tests'],
    tools: [
      { name: 'Figma', does: 'Screens, clickable prototypes and design handoff', billing: 'vendor', icon: 'siFigma' },
      { name: 'Design system', does: 'Shared colours, type, spacing and components for every app', billing: 'self', logo: 'design.svg' },
      { name: 'Material Design', does: 'Interaction patterns the portals build on', billing: 'free', icon: 'siMaterialdesign' },
      { name: 'Storybook', does: 'Every component in every state, reviewed before release', billing: 'free', icon: 'siStorybook' },
      { name: 'Lucide icons', does: 'One consistent icon set', billing: 'free', icon: 'siLucide' },
      { name: 'Google Fonts', does: 'Typefaces, self-hosted for speed and privacy', billing: 'free', icon: 'siGooglefonts' },
      { name: 'LottieFiles', does: 'Light animations for onboarding and empty states', billing: 'free', icon: 'siLottiefiles' },
      { name: 'Lighthouse', does: 'Speed, accessibility and SEO checks', billing: 'free', icon: 'siLighthouse' },
    ],
  },
  {
    id: 'ai',
    name: 'AI',
    job: 'In-app AI assistant, lead scoring, speech-to-text and content.',
    more: ['Llama', 'Mistral', 'ElevenLabs', 'Deepgram'],
    tools: [
      { name: 'OpenAI', does: 'Chat, extraction and content', billing: 'vendor', logo: 'openai.svg' },
      { name: 'Gemini', does: 'Multimodal and long-context tasks', billing: 'vendor', icon: 'siGooglegemini' },
      { name: 'Claude', does: 'Reasoning, writing and agent work', billing: 'vendor', icon: 'siClaude' },
      { name: 'Sarvam AI', does: 'Indian-language speech and text', billing: 'vendor', logo: 'sarvam.svg' },
      { name: 'Whisper', does: 'Speech-to-text, self-hosted', billing: 'self', logo: 'openai.svg' },
    ],
  },
  {
    id: 'media',
    name: 'Media & maps',
    job: 'Uploads, stock media, music, maps and reels.',
    more: ['Cloudinary', 'Mapbox', 'Mux', 'AWS S3'],
    tools: [
      { name: 'ImageKit', does: 'Image and video uploads with a CDN', billing: 'vendor', logo: 'imagekit.png' },
      { name: 'Pexels', does: 'Free stock photos and video', billing: 'free', icon: 'siPexels' },
      { name: 'Pixabay', does: 'Free stock media', billing: 'free', icon: 'siPixabay' },
      { name: 'Jamendo', does: 'Royalty-free music for reels', billing: 'vendor', logo: 'jamendo.png' },
      { name: 'Google Maps', does: 'Maps, places and distance', billing: 'vendor', icon: 'siGooglemaps' },
      { name: 'Google Drive', does: 'Shared files and exports', billing: 'vendor', icon: 'siGoogledrive' },
      { name: 'Remotion', does: 'Reels rendered from code', billing: 'vendor', logo: 'remotion.svg' },
    ],
  },
  {
    id: 'marketing',
    name: 'Marketing & social',
    job: 'Social publishing, inbox, lead research and traffic.',
    more: ['Meta Ads', 'Google Ads', 'Mixpanel', 'PostHog'],
    tools: [
      { name: 'Instagram', does: 'Publishing and inbox', billing: 'free', icon: 'siInstagram' },
      { name: 'Facebook', does: 'Publishing and inbox', billing: 'free', icon: 'siFacebook' },
      { name: 'Threads', does: 'Publishing', billing: 'free', icon: 'siThreads' },
      { name: 'YouTube', does: 'Video publishing', billing: 'free', icon: 'siYoutube' },
      { name: 'LinkedIn', does: 'Company page publishing', billing: 'free', logo: 'linkedin.svg' },
      { name: 'X', does: 'Publishing', billing: 'vendor', icon: 'siX' },
      { name: 'Serper', does: 'Google search API for lead research', billing: 'vendor', logo: 'serper.png' },
      { name: 'Google Analytics', does: 'Website and app traffic', billing: 'free', icon: 'siGoogleanalytics' },
    ],
  },
  {
    id: 'wallet',
    name: 'Wallet passes',
    job: 'Tickets in the phone wallet.',
    more: ['Samsung Wallet', 'PassKit'],
    tools: [
      { name: 'Apple Wallet', does: 'Tickets on iPhone', billing: 'vendor', icon: 'siApple' },
      { name: 'Google Wallet', does: 'Tickets on Android', billing: 'free', icon: 'siGooglepay' },
    ],
  },
  {
    id: 'dns',
    name: 'Domains & DNS',
    job: 'Domains and DNS.',
    more: ['Route 53', 'Namecheap'],
    tools: [
      { name: 'GoDaddy', does: 'Domain registration', billing: 'vendor', icon: 'siGodaddy' },
      { name: 'Cloudflare', does: 'DNS and protection', billing: 'vendor', icon: 'siCloudflare' },
    ],
  },
  {
    id: 'observability',
    name: 'Observability',
    job: 'Logs and errors.',
    more: ['Sentry', 'Grafana', 'Uptime Kuma'],
    tools: [{ name: 'SigNoz', does: 'Logs, traces and errors in one place', billing: 'self', logo: 'signoz.svg' }],
  },
  {
    id: 'testing',
    name: 'Testing',
    job: 'Unit, integration and end-to-end tests.',
    more: ['Playwright', 'k6', 'Detox', 'Maestro'],
    tools: [
      { name: 'Jest', does: 'Unit and integration tests', billing: 'free', icon: 'siJest' },
      { name: 'Vitest', does: 'Fast unit tests', billing: 'free', icon: 'siVitest' },
      { name: 'Cypress', does: 'Browser end-to-end tests', billing: 'free', icon: 'siCypress' },
      { name: 'E2E + stress workflows', does: 'Full journeys and load tests in CI', billing: 'free', icon: 'siGithubactions' },
    ],
  },
  {
    id: 'mcp',
    name: 'MCP & integrations',
    job: 'AI tools that do portal work, with the same permissions and audit log as the portal.',
    more: ['Slack connector', 'Google Calendar', 'Notion', 'Zapier'],
    tools: [
      { name: 'MCP server', does: 'Every app’s portal actions as tools Claude and other AI assistants can call', billing: 'self', icon: 'siModelcontextprotocol' },
      { name: 'MongoDB connector', does: 'Lets the AI read app data through checked queries', billing: 'self', icon: 'siMongodb' },
      { name: 'Gmail connector', does: 'Lets the AI read and draft mail for the team', billing: 'self', icon: 'siGmail' },
      { name: 'MCP connector', does: 'Joins other MCP servers into one toolset', billing: 'self', icon: 'siModelcontextprotocol' },
    ],
  },
];

export const toolCount = categories.reduce((n, c) => n + c.tools.length, 0);
