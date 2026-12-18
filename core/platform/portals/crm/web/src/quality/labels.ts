/** Words for what the quality API answers in codes. */
import type { Tone } from '@dashapp/platform-ui';

export const AUTO_CHECK_LABELS: Record<string, string> = {
  none: 'Checked by hand',
  'crm-uniqueness': 'Not a duplicate in the CRM',
  'email-deliverable': 'Email passes the verifier',
  'website-reachable': 'Website opens',
  'has-phone': 'Has a phone number',
  'has-social-profile': 'Has a social profile',
  'maps-listing': 'Has a maps listing',
  'maps-reviews-min': 'Maps listing has at least N reviews',
  'social-followers-min': 'Social profile has at least N followers',
  'days-since-last-post': 'Posted within the last N days',
};

/** What the threshold of a threshold check means. */
export const THRESHOLD_LABELS: Record<string, string> = {
  'maps-reviews-min': 'Minimum reviews',
  'social-followers-min': 'Minimum followers',
  'days-since-last-post': 'Maximum days since the last post',
};

export const checkLabel = (check: string): string => AUTO_CHECK_LABELS[check] ?? check;

export const STATUS: Record<string, { label: string; tone: Tone }> = {
  verified: { label: 'Verified', tone: 'good' },
  failed: { label: 'Not met', tone: 'bad' },
  pending: { label: 'Pending', tone: 'warn' },
  partial: { label: 'Partly verified', tone: 'info' },
  passed: { label: 'Passed', tone: 'good' },
};
export const statusOf = (s: string | null | undefined) => (s ? STATUS[s] : undefined) ?? { label: s ?? '—', tone: 'neutral' as Tone };

export const QUALIFICATION: Record<string, { label: string; tone: Tone }> = {
  qualified: { label: 'Qualified', tone: 'good' },
  'not-qualified': { label: 'Not qualified', tone: 'bad' },
  'pending-verification': { label: 'Pending verification', tone: 'warn' },
};

export const VERIFICATION: Record<string, string> = { complete: 'Verification complete', 'in-progress': 'Verification in progress', pending: 'Not verified yet' };

export const TRIGGERS: Record<string, string> = {
  create: 'Lead created',
  update: 'Lead edited',
  evidence: 'Evidence recorded',
  recalculate: 'Recalculated',
  'config-publish': 'Model published',
  research: 'Added from research',
  backfill: 'Backfill',
};

export const VIA: Record<string, string> = { manual: 'By hand', mcp: 'Through MCP', system: 'Automatic', ai: 'By AI' };

export const CHANGE_KINDS: Record<string, string> = {
  'config-draft': 'Draft saved',
  'config-publish': 'Published',
  'config-discard': 'Draft discarded',
  'config-share': 'Back to the shared model',
  score: 'Scored',
  evidence: 'Evidence',
};

export const MODEL_STATUS: Record<string, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'warn' },
  published: { label: 'Published', tone: 'good' },
  archived: { label: 'Archived', tone: 'neutral' },
};

export const DIAGNOSTICS: Record<string, string> = {
  API_RESTRICTED: 'The provider refused the request',
  PERMISSION_MISSING: 'The provider is not set up or lacks a permission',
  TOKEN_EXPIRED: 'The provider sign-in expired',
  RATE_LIMITED: 'The provider asked us to slow down',
  TEMPORARY_ERROR: 'The provider had a temporary error',
  REAUTHORIZATION_REQUIRED: 'The provider needs signing in again',
  INSUFFICIENT_EVIDENCE: 'Not enough evidence to decide',
  CONFLICTING_EVIDENCE: 'A check disagrees with a decision',
  UNVERIFIABLE_PROFILE: 'The profile could not be read',
};

export const ORIGINS: Record<string, string> = { research: 'Lead research', manual: 'Added by hand' };

export const RESEARCH_STATUS: Record<string, string> = { new: 'New', added: 'Added', rejected: 'Rejected', duplicate: 'Duplicate' };

/** "+4.5", "-2", "0". */
export const signed = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : n > 0 ? `+${n}` : String(n));
