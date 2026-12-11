// Home page content. Wording is unchanged from the previous site; `tab` is the short label used in the feature selector.
export const features = [
  {
    tab: 'Brief',
    title: 'From brief to working app',
    body: 'Describe the product in plain words. An agent writes the plan against your engineering standards, then builds the Rust API, the Kotlin Multiplatform app for iOS and Android, the web app, and the Astro website, with tests.',
  },
  {
    tab: 'Standards',
    title: 'Standards that every build follows',
    body: 'Architecture, security, privacy, accessibility, SEO, SSL, testing and release rules live in one library. Every app and every change is checked against them, so app ten is built like app one.',
  },
  {
    tab: 'Portals',
    title: 'A portal for every app',
    body: 'Each app gets its own CRM, Tech, Marketing, Communication and Analytics portal, each with its own MongoDB database, KPIs and charts. Customize fields per app without code.',
  },
  {
    tab: 'Integrations',
    title: 'Integrations in one place',
    body: 'App Store Connect, Google Play, GitHub, Slack, email, SMS, WhatsApp, maps, analytics and social accounts are set up once and synced to each app’s staging and production environments.',
  },
  {
    tab: 'Releases',
    title: 'Releases without the busywork',
    body: 'Publishing commits the app, runs CI only for what changed, and sends test builds to TestFlight and Google Play internal testing. Production releases wait for approval.',
  },
  {
    tab: 'Marketing',
    title: 'Marketing assets from the real app',
    body: 'Store screenshots, banners and a walkthrough video are rendered from screenshots of the running app, after you approve it.',
  },
] as const;

export const steps = [
  { n: '01', title: 'Describe it', body: 'Name the app and say what it should do. Add notes and design references if you have them.' },
  { n: '02', title: 'Plan and build', body: 'The agent writes docs/PLAN.md against the standards, then builds server, app and website with tests.' },
  { n: '03', title: 'Review it running', body: 'You get local links and screenshots of the running app, and approve it or ask for changes.' },
  { n: '04', title: 'Ship and keep going', body: 'Test builds go to the stores. Change the app later with a prompt; every change follows the same steps.' },
] as const;

export const stack = [
  'Rust · Axum · GraphQL',
  'MongoDB',
  'Kotlin Multiplatform',
  'Astro',
  'Docker',
  'Nginx · Let’s Encrypt',
  'GitHub Actions',
  'MCP',
] as const;

export const mcpChecks = [
  'Bearer-token authentication on every call',
  'Typed, validated inputs and optimistic concurrency',
  'Every tool call written to an audit log',
] as const;

export const mcpConfig = `{
  "mcpServers": {
    "dashapp": {
      "type": "http",
      "url": "https://dashapp.cloud/mcp",
      "headers": {
        "Authorization": "Bearer <token>"
      }
    }
  }
}`;
