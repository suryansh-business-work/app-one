import type { CustomSections } from '@dashapp/platform-ui';
import { Certificates, PortMapping, StagingHosts } from './Domains.tsx';
import { FeatureFlags } from './FeatureFlags.tsx';
import { Environments, PackageUpdates, RuntimeHealth } from './Operations.tsx';
import { BlockedClients, RateLimits, Systems } from './RateLimits.tsx';
import { AccountDeletions, Backups, VerificationRequests } from './Security.tsx';
import { Payments } from './Payments.tsx';
import { Secrets } from './Secrets.tsx';
import { Settings } from './Settings.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  'runtime-health': RuntimeHealth,
  'feature-flags': FeatureFlags,
  'package-updates': PackageUpdates,
  environments: Environments,
  'staging-hosts': StagingHosts,
  'port-mapping': PortMapping,
  'ssl-certificates': Certificates,
  'rate-limits': RateLimits,
  'rate-limit-systems': Systems,
  'blocked-clients': BlockedClients,
  'login-verifications': VerificationRequests,
  'deletion-requests': AccountDeletions,
  backups: Backups,
  secrets: Secrets,
  payments: Payments,
  settings: Settings,
};
