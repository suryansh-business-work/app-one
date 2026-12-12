import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

// SITE_URL is the public origin of this website (canonical links and the sitemap). The host is not chosen yet
// (see docs/PLAN.md), so the default is a placeholder until deployment.
export default defineConfig({
  site: process.env.SITE_URL || 'https://hello.dashapp.cloud',
  output: 'static',
  trailingSlash: 'never',
  build: { format: 'file' },
  integrations: [sitemap()],
  // Emit scripts as files, never inline, so a Content-Security-Policy can stay script-src 'self'.
  vite: { build: { assetsInlineLimit: 0 } },
});
