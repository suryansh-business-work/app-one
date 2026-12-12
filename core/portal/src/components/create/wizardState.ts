import type { AgentKind } from '../../api.ts';

export type Domains = { appDomain: string; apiDomain: string };
export type WizardState = {
  name: string;
  /** What the app should do. The agent plans and builds the app from it. */
  prompt: string;
  agent: AgentKind;
  slackChannelId: string;
  domains: { staging: Domains; production: Domains };
  /** True once the user edits a domain, so later name changes stop overwriting it. */
  domainsTouched: boolean;
  integrations: string[];
};

/**
 * Suggested hosts under the global root domain. Single-level names (petcare-staging-api.example.com, not
 * api.petcare.staging.example.com) stay inside Cloudflare's free Universal SSL certificate for *.example.com.
 */
export function suggestDomains(slug: string, root: string): WizardState['domains'] {
  if (!slug || !root) return { staging: { appDomain: '', apiDomain: '' }, production: { appDomain: '', apiDomain: '' } };
  return {
    production: { appDomain: `${slug}.${root}`, apiDomain: `${slug}-api.${root}` },
    staging: { appDomain: `${slug}-staging.${root}`, apiDomain: `${slug}-staging-api.${root}` },
  };
}
