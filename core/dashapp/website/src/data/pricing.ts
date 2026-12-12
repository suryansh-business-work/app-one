// Every rate behind the /pricing estimate. DashApp prices are in Indian rupees before taxes; each tool line is in
// the currency its provider bills in. The page converts both into the visitor's currency (src/scripts/currency.ts).
// Change a number here and the page, the summary and the meeting request all follow. The choices are the same ones
// the MVP builder offers (src/data/site.ts), so a feature or module added there must get a price here: TypeScript
// refuses the build until it has one.
//
// Two bills, kept apart on purpose:
//  - tools: what each provider charges the client (see /tech-stacks). Ranges built from each provider's public
//    price list, which the page links to.
//  - build: what DashApp charges once for the agreed MVP scope, plus an optional monthly support plan.
// Every figure is an estimate, not a quote: the page says to allow 20-30% either way.
import type { BUSINESS_MODULES, FEATURES } from './site';
import type { Platform } from '../scripts/lead';

export interface Range {
  low: number;
  high: number;
}

export type FeatureName = (typeof FEATURES)[number][0];
export type ModuleName = (typeof BUSINESS_MODULES)[number][0];

/** Monthly active users, the slider stops. */
export const userStops = [500, 2_000, 10_000, 50_000, 200_000] as const;
/** The slider starts here (2,000 users). */
export const defaultUserStop = 1;
/** From this many users the next level of the stack on /tech-stacks is likely. */
export const growthUsers = 50_000;

/** What every build includes: PRD, design on the shared component library, API, database, sign-in, admin portal, analytics, CI/CD and deployment. */
export const core = { name: 'Core platform', build: 60_000 };

/** The platforms the estimate offers: the builder's three, plus TV and watch apps, which start unticked. */
export type PlanPlatform = Platform | 'tv' | 'watch';

export const platformPrices: Record<PlanPlatform, { name: string; build: number }> = {
  web: { name: 'Mobile web', build: 25_000 },
  ios: { name: 'iOS', build: 25_000 },
  android: { name: 'Android', build: 35_000 },
  tv: { name: 'TV', build: 40_000 },
  watch: { name: 'Watch', build: 30_000 },
};

/** Shown on the TV and Watch cards. Their build and store timing is planned in the meeting. */
export const extraPlatformDetail: Record<Exclude<PlanPlatform, Platform>, string> = {
  tv: 'Apple TV, Fire TV (Alexa), Android TV, Samsung and LG smart TVs',
  watch: 'Apple Watch, Wear OS (Galaxy Watch, Pixel Watch), Garmin and others',
};

export const featurePrices: Record<FeatureName, number> = {
  'Sign-up and login': 0,
  'User profiles': 5_000,
  'Search and filters': 10_000,
  'Booking and scheduling': 20_000,
  Payments: 15_000,
  'Chat and messaging': 20_000,
  'Push notifications': 8_000,
  'Maps and location': 12_000,
  'Photo and file uploads': 8_000,
  'Reviews and ratings': 8_000,
  'Content and listings': 10_000,
  'Offline mode': 20_000,
  'Multiple languages': 10_000,
};

/** The admin portal is part of the core, so it costs nothing extra. */
export const modulePrices: Record<ModuleName, number> = {
  'Admin portal': 0,
  'Analytics dashboard': 15_000,
  'CRM portal': 30_000,
  'Marketing portal': 25_000,
  Email: 5_000,
  'SMS and OTP': 8_000,
  'WhatsApp messages': 12_000,
  'MCP tools for AI agents': 15_000,
};

/** Ticked when the page loads. */
export const presetPlatforms: Platform[] = ['web', 'ios', 'android'];
export const presetFeatures: FeatureName[] = ['Sign-up and login', 'User profiles', 'Payments', 'Push notifications'];
export const presetModules: ModuleName[] = ['Admin portal', 'Analytics dashboard', 'SMS and OTP'];

export type InfraId = 'shared' | 'dedicated';
export const infras: { id: InfraId; name: string; blurb: string; build: number }[] = [
  { id: 'shared', name: 'Shared server', blurb: 'Your app runs beside others on a managed server. Right for an MVP.', build: 0 },
  { id: 'dedicated', name: 'Dedicated server', blurb: 'A server of your own, set up and hardened by us.', build: 15_000 },
];

export type SupportId = 'none' | 'care' | 'growth';
export const supportPlans: { id: SupportId; name: string; blurb: string; monthly: number }[] = [
  { id: 'none', name: 'No plan', blurb: 'We hand over the code, servers and accounts.', monthly: 0 },
  { id: 'care', name: 'Care', blurb: 'Hosting, monitoring, security updates and small fixes.', monthly: 15_000 },
  { id: 'growth', name: 'Growth', blurb: 'Care, plus a monthly release of new features.', monthly: 45_000 },
];

/** An estimate is shown as a range: this much below and above the sum. */
export const buildSpread: Range = { low: 0.9, high: 1.15 };

/** A provider behind a tool line, with its own pricing page and list price as the provider states it. */
export interface Vendor {
  name: string;
  /** The provider's official pricing or programme page. */
  url: string;
  /** The list price as the provider shows it, in its own currency. Left out where it depends on volume or region. */
  price?: string;
}

/** The currencies the tool lines are written in; the page converts them into the visitor's currency. */
export type BaseCurrency = 'INR' | 'USD';

export interface ToolLine {
  id: string;
  name: string;
  /** The services on /tech-stacks this line pays for. */
  covers: string;
  /** Anchor on /tech-stacks: a category or a group id. */
  anchor: string;
  /** The currency of `fixed`, `perThousand` and `setup`: the one the provider bills in. */
  currency: BaseCurrency;
  /** Per month, whatever the traffic. */
  fixed: Range;
  /** Per month for every 1,000 monthly users. */
  perThousand: Range;
  /** Paid up front, before launch (Google Play once; Apple once a year). */
  setup?: Range;
  /** Applies only when one of these is chosen. No condition: every app has it. */
  needs?: { features?: FeatureName[]; modules?: ModuleName[]; platforms?: Platform[]; infra?: InfraId[] };
  /** Shown instead of an amount, for costs that do not fit a monthly figure. */
  note?: string;
  vendors: Vendor[];
}

const HOSTINGER: Vendor = { name: 'Hostinger KVM 8 VPS', url: 'https://www.hostinger.com/vps-hosting', price: 'US$25.99 – 49.99 / month' };
const LETSENCRYPT: Vendor = { name: "Let's Encrypt TLS", url: 'https://letsencrypt.org/', price: 'Free' };

export const toolLines: ToolLine[] = [
  {
    id: 'hosting-shared', name: 'Hosting (shared)', covers: 'Your share of a managed VPS, TLS', anchor: 'hosting', currency: 'INR',
    fixed: { low: 800, high: 1_500 }, perThousand: { low: 20, high: 50 }, needs: { infra: ['shared'] },
    vendors: [{ ...HOSTINGER, price: 'US$25.99 – 49.99 / month for the server, shared by several apps' }, LETSENCRYPT],
  },
  {
    id: 'hosting-dedicated', name: 'Hosting (dedicated)', covers: 'Your own VPS, Docker Hub, TLS', anchor: 'hosting', currency: 'USD',
    fixed: { low: 26, high: 55 }, perThousand: { low: 0.25, high: 0.6 }, needs: { infra: ['dedicated'] },
    vendors: [HOSTINGER, { name: 'Docker Hub', url: 'https://www.docker.com/pricing/' }, LETSENCRYPT],
  },
  {
    id: 'cicd', name: 'CI/CD & code quality', covers: 'GitHub, Codecov, SonarQube', anchor: 'cicd', currency: 'USD',
    fixed: { low: 12, high: 48 }, perThousand: { low: 0, high: 0 },
    vendors: [
      { name: 'GitHub Team', url: 'https://github.com/pricing', price: 'US$4 / user / month' },
      { name: 'Codecov', url: 'https://about.codecov.io/pricing/' },
      { name: 'SonarQube', url: 'https://www.sonarsource.com/plans-and-pricing/' },
    ],
  },
  {
    id: 'dns', name: 'Domain & DNS', covers: 'GoDaddy, Cloudflare', anchor: 'dns', currency: 'USD',
    fixed: { low: 1, high: 20 }, perThousand: { low: 0, high: 0 },
    vendors: [
      { name: 'GoDaddy domains', url: 'https://www.godaddy.com/domains', price: 'Billed yearly, by domain ending' },
      { name: 'Cloudflare', url: 'https://www.cloudflare.com/plans/', price: 'Free plan' },
    ],
  },
  {
    id: 'email', name: 'Email', covers: 'Google Workspace', anchor: 'email', currency: 'USD',
    fixed: { low: 7, high: 42 }, perThousand: { low: 0, high: 0 }, needs: { modules: ['Email'] },
    vendors: [{ name: 'Google Workspace Business Starter', url: 'https://workspace.google.com/pricing', price: 'US$7 / user / month (yearly), US$8.40 (monthly)' }],
  },
  {
    id: 'apple', name: 'Apple Developer Program', covers: 'App Store Connect, TestFlight', anchor: 'releases', currency: 'USD',
    fixed: { low: 0, high: 0 }, perThousand: { low: 0, high: 0 }, setup: { low: 99, high: 99 }, needs: { platforms: ['ios'] },
    vendors: [{ name: 'Apple Developer Program', url: 'https://developer.apple.com/', price: 'US$99, paid up front, renews yearly' }],
  },
  {
    id: 'google-play', name: 'Google Play Console', covers: 'Google Play listing and releases', anchor: 'releases', currency: 'USD',
    fixed: { low: 0, high: 0 }, perThousand: { low: 0, high: 0 }, setup: { low: 25, high: 25 }, needs: { platforms: ['android'] },
    vendors: [{ name: 'Google Play Console', url: 'https://developer.android.com/', price: 'US$25 one time' }],
  },
  {
    id: 'app-builds', name: 'App builds & updates', covers: 'Expo EAS', anchor: 'releases', currency: 'USD',
    fixed: { low: 0, high: 19 }, perThousand: { low: 0, high: 0 }, needs: { platforms: ['ios', 'android'] },
    vendors: [{ name: 'Expo EAS', url: 'https://expo.dev/pricing', price: 'Free plan; Starter US$19 / month + usage' }],
  },
  {
    id: 'sms', name: 'SMS & OTP', covers: 'MSG91, Twilio', anchor: 'sms', currency: 'INR',
    fixed: { low: 0, high: 0 }, perThousand: { low: 400, high: 900 }, needs: { modules: ['SMS and OTP'] },
    vendors: [
      { name: 'MSG91', url: 'https://msg91.com/pricing/otpwidget', price: 'Per SMS, by volume' },
      { name: 'Twilio SMS', url: 'https://www.twilio.com/en-us/sms/pricing', price: 'Per SMS, by country' },
    ],
  },
  {
    id: 'whatsapp', name: 'WhatsApp', covers: 'AiSensy, Meta conversation fees', anchor: 'whatsapp', currency: 'INR',
    fixed: { low: 1_000, high: 2_500 }, perThousand: { low: 300, high: 1_500 }, needs: { modules: ['WhatsApp messages'] },
    vendors: [
      { name: 'AiSensy', url: 'https://aisensy.com/pricing' },
      { name: 'WhatsApp Business Platform', url: 'https://developers.facebook.com/docs/whatsapp/pricing', price: 'Per message, set by Meta' },
    ],
  },
  {
    id: 'media', name: 'Media & maps', covers: 'ImageKit, Google Maps', anchor: 'media', currency: 'USD',
    fixed: { low: 0, high: 48 }, perThousand: { low: 0.6, high: 3.6 }, needs: { features: ['Maps and location', 'Photo and file uploads'] },
    vendors: [
      { name: 'ImageKit', url: 'https://imagekit.io/plans/', price: 'Free plan, then by usage' },
      { name: 'Google Maps Platform', url: 'https://mapsplatform.google.com/pricing/', price: 'Free monthly usage, then pay as you go' },
    ],
  },
  {
    id: 'marketing', name: 'Social & lead research', covers: 'X API, Serper', anchor: 'marketing', currency: 'USD',
    fixed: { low: 0, high: 48 }, perThousand: { low: 0, high: 0 }, needs: { modules: ['Marketing portal'] },
    vendors: [
      { name: 'X API', url: 'https://developer.x.com/en/products/x-api' },
      { name: 'Serper', url: 'https://serper.dev/' },
    ],
  },
  {
    id: 'payments', name: 'Payments', covers: 'Razorpay', anchor: 'payments', currency: 'INR',
    fixed: { low: 0, high: 0 }, perThousand: { low: 0, high: 0 }, needs: { features: ['Payments'] }, note: '2% + GST per payment',
    vendors: [{ name: 'Razorpay', url: 'https://razorpay.com/pricing/', price: '2% per payment + GST (standard plan)' }],
  },
];
