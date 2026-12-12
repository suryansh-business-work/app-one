import type { DnsRecord, Environment } from './catalog/index.ts';
import { recordsSchema } from './catalog/schema.ts';
import { cloudflareZone } from './clients/connectors.ts';
import { fetchService, text } from './clients/http.ts';
import { resolve } from './integrations.ts';
import { HttpError } from './validate.ts';

export type PlannedRecord = DnsRecord & { action: 'create' | 'update' | 'unchanged'; existingId: string | null; current: string | null };
export type DnsPlan = { zone: string; environment: Environment; records: PlannedRecord[] };

type CfRecord = { id: string; type: string; name: string; content: string; proxied?: boolean; priority?: number };
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

async function cloudflare(appId: string): Promise<{ token: string; zoneId: string }> {
  const config = await resolve('cloudflare', 'shared', appId) ?? await resolve('cloudflare', 'shared');
  if (!config?.apiToken || !config.zoneId) throw new HttpError(400, 'Set up Cloudflare (API token and zone ID) in Integrations to manage DNS');
  return { token: config.apiToken, zoneId: config.zoneId };
}

/** Records this app environment should have: the app and API hosts pointing at the server, plus any extra records. */
export async function desiredRecords(appId: string, env: Environment): Promise<DnsRecord[]> {
  const config = await resolve('dns', env, appId);
  if (!config?.appDomain || !config.apiDomain || !config.target) throw new HttpError(400, `Enable DNS for this app and enter the ${env} domains and server address`);
  const proxied = config.proxied !== 'false';
  const type = IPV4.test(config.target) ? 'A' : 'CNAME';
  const extra = recordsSchema.parse(JSON.parse(config.records || '[]'));
  return [
    { type, name: config.appDomain, content: config.target, proxied },
    { type, name: config.apiDomain, content: config.target, proxied },
    ...extra,
  ];
}

async function cf(token: string, path: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  const response = await fetchService('Cloudflare', `https://api.cloudflare.com/client/v4${path}`, {
    ...init, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...init.headers },
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.success !== true) throw new HttpError(502, `Cloudflare: ${text((body.errors as Array<Record<string, unknown>> | undefined)?.[0]?.message) || `HTTP ${response.status}`}`);
  return body;
}

/** Compares the desired records with Cloudflare and lists what would be created or updated. Changes nothing. */
export async function planDns(appId: string, env: Environment): Promise<DnsPlan> {
  const { token, zoneId } = await cloudflare(appId);
  const zone = await cloudflareZone(token, zoneId);
  const desired = await desiredRecords(appId, env);
  const outside = desired.filter((r) => r.name !== zone && !r.name.endsWith(`.${zone}`));
  if (outside.length) throw new HttpError(400, `${outside.map((r) => r.name).join(', ')} is not inside the Cloudflare zone ${zone}`);
  const records = await Promise.all(desired.map(async (record): Promise<PlannedRecord> => {
    const body = await cf(token, `/zones/${zoneId}/dns_records?type=${record.type}&name=${encodeURIComponent(record.name)}`);
    const matches = (body.result as CfRecord[]) ?? [];
    // TXT and MX can have several values per name; match on content. A, AAAA and CNAME are updated in place.
    const existing = record.type === 'TXT' || record.type === 'MX' ? matches.find((m) => m.content.replaceAll('"', '') === record.content.replaceAll('"', '')) : matches[0];
    if (!existing) return { ...record, action: 'create', existingId: null, current: null };
    const same = existing.content === record.content && (existing.proxied ?? false) === record.proxied;
    return { ...record, action: same ? 'unchanged' : 'update', existingId: existing.id, current: `${existing.content}${existing.proxied ? ' (proxied)' : ''}` };
  }));
  return { zone, environment: env, records };
}

/** Applies the plan in Cloudflare. Only creates and updates; never deletes records. */
export async function applyDns(appId: string, env: Environment): Promise<DnsPlan & { applied: number }> {
  const plan = await planDns(appId, env);
  const { token, zoneId } = await cloudflare(appId);
  let applied = 0;
  for (const record of plan.records.filter((r) => r.action !== 'unchanged')) {
    const payload = JSON.stringify({ type: record.type, name: record.name, content: record.content, proxied: record.proxied, ttl: 1, ...(record.priority === undefined ? {} : { priority: record.priority }), comment: 'Managed by Standards Portal' });
    if (record.action === 'create') await cf(token, `/zones/${zoneId}/dns_records`, { method: 'POST', body: payload });
    else await cf(token, `/zones/${zoneId}/dns_records/${record.existingId}`, { method: 'PATCH', body: payload });
    applied++;
  }
  return { ...(await planDns(appId, env)), applied };
}
