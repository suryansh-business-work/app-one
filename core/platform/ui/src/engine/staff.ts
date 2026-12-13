import { useEffect, useState } from 'react';
import { orgApi, request, withQuery } from '../api.ts';
import { useDebounced } from '../hooks.ts';
import { asError, useOrgSlug } from './org.ts';

/**
 * The organization's staff directory (core/platform/README.md, "Staff directory"): the members who may open this
 * portal, sorted by name. People are known by their email.
 *
 *   GET /api/o/:org/staff?q=&limit=20             → { items: StaffMember[] }   name or email matches q; limit 1 to 50
 *   GET /api/o/:org/staff?emails=a@x.com,b@y.com  → { items: StaffMember[] }   at most 100 addresses
 */
export type StaffMember = {
  email: string;
  /** The name they last signed in with, or their email. */
  name: string;
  role: 'owner' | 'admin' | 'member';
};

export const staffPath = (org: string) => `${orgApi(org)}/staff`;

export function searchStaff(org: string, q: string, { limit = 20, signal }: { limit?: number; signal?: AbortSignal } = {}): Promise<StaffMember[]> {
  const params = new URLSearchParams();
  if (q.trim()) params.set('q', q.trim());
  params.set('limit', String(Math.min(50, Math.max(1, limit))));
  return request<{ items: StaffMember[] }>(withQuery(staffPath(org), params.toString()), { signal }).then((page) => page.items);
}

/** The members with these emails (someone no longer in the organization is left out). */
export function staffByEmails(org: string, emails: readonly string[], signal?: AbortSignal): Promise<StaffMember[]> {
  const unique = [...new Set(emails.filter(Boolean))].slice(0, 100);
  if (unique.length === 0) return Promise.resolve([]);
  return request<{ items: StaffMember[] }>(withQuery(staffPath(org), new URLSearchParams({ emails: unique.join(',') }).toString()), { signal }).then((page) => page.items);
}

/** Staff matching `q` (debounced 250 ms), for pickers. */
export function useStaffSearch(q: string, options: { org?: string; limit?: number; enabled?: boolean } = {}) {
  const org = useOrgSlug(options.org);
  const query = useDebounced(q, 250);
  const [items, setItems] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const enabled = options.enabled !== false;

  useEffect(() => {
    if (!org || !enabled) return undefined;
    const controller = new AbortController();
    setLoading(true);
    searchStaff(org, query, { limit: options.limit, signal: controller.signal })
      .then((found) => { setItems(found); setError(null); })
      .catch((err: unknown) => { if (!controller.signal.aborted) setError(asError(err)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [org, query, enabled, options.limit]);

  return { items, loading: loading || query !== q, error };
}
