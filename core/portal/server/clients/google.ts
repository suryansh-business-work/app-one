import { loadIntegration } from '../integrations.ts';
import { HttpError } from '../validate.ts';
import { fetchService } from './http.ts';
import { signJwt } from './jwt.ts';
import { decodeReport, parsePlayInstallsCsv, type AndroidDailyInstalls } from './reports.ts';

const PUBLISHER = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
const SCOPES = { publisher: 'https://www.googleapis.com/auth/androidpublisher', storage: 'https://www.googleapis.com/auth/devstorage.read_only' };
const tokens = new Map<string, { value: string; expires: number }>();

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string };

async function account(): Promise<{ sa: ServiceAccount; config: Record<string, string> }> {
  const config = await loadIntegration('google');
  return { sa: JSON.parse(config.serviceAccountJson ?? '{}') as ServiceAccount, config };
}

/** OAuth access token for the service account (JWT bearer grant), cached until shortly before it expires. */
async function accessToken(scope: string): Promise<string> {
  const { sa } = await account();
  const key = `${sa.client_email}:${scope}`;
  const now = Math.floor(Date.now() / 1000);
  const cached = tokens.get(key);
  if (cached && cached.expires > now + 60) return cached.value;
  const audience = sa.token_uri ?? 'https://oauth2.googleapis.com/token';
  const assertion = signJwt('RS256', {}, { iss: sa.client_email, scope, aud: audience, iat: now, exp: now + 3600 }, sa.private_key);
  const response = await fetchService('Google OAuth', audience, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const data = (await response.json().catch(() => null)) as { access_token?: string; expires_in?: number; error_description?: string } | null;
  if (!response.ok || !data?.access_token) throw new HttpError(502, `Google sign-in failed: ${data?.error_description ?? `HTTP ${response.status}`}`);
  tokens.set(key, { value: data.access_token, expires: now + (data.expires_in ?? 3600) });
  return data.access_token;
}

async function google(url: string, scope: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetchService('Google Play', url, { ...init, headers: { ...init.headers, authorization: `Bearer ${await accessToken(scope)}` } });
  if (response.ok || response.status === 404) return response;
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  throw new HttpError(502, `Google Play: ${body?.error?.message ?? `HTTP ${response.status}`}`);
}

function bucketName(config: Record<string, string>): string | null {
  if (config.reportsBucket) return config.reportsBucket;
  return config.developerId ? `pubsite_prod_rev_${config.developerId}` : null;
}

export async function testGoogle(): Promise<string> {
  const { sa, config } = await account();
  await accessToken(SCOPES.publisher);
  const bucket = bucketName(config);
  if (!bucket) return `Signed in as ${sa.client_email}. Add the developer ID to read install reports.`;
  const response = await google(`https://storage.googleapis.com/storage/v1/b/${bucket}/o?prefix=stats/installs/&maxResults=1`, SCOPES.storage);
  return response.status === 404
    ? `Signed in as ${sa.client_email}, but the reports bucket ${bucket} was not found. Check the developer ID or bucket name.`
    : `Signed in as ${sa.client_email}. Install reports are readable from ${bucket}.`;
}

export type AndroidTrack = { track: string; releases: Array<{ name: string; versionCodes: string[]; status: string; userFraction: number | null }> };

/** Reads release tracks through a temporary edit, which is always deleted afterwards. */
export async function androidTracks(packageName: string): Promise<AndroidTrack[] | null> {
  const base = `${PUBLISHER}/${encodeURIComponent(packageName)}/edits`;
  const created = await google(base, SCOPES.publisher, { method: 'POST' });
  if (created.status === 404) return null;
  const { id } = (await created.json()) as { id: string };
  try {
    const response = await google(`${base}/${id}/tracks`, SCOPES.publisher);
    const data = (await response.json()) as { tracks?: Array<{ track: string; releases?: Array<{ name?: string; versionCodes?: string[]; status?: string; userFraction?: number }> }> };
    return (data.tracks ?? []).map((track) => ({
      track: track.track,
      releases: (track.releases ?? []).map((release) => ({
        name: release.name ?? '', versionCodes: release.versionCodes ?? [], status: release.status ?? '', userFraction: release.userFraction ?? null,
      })),
    }));
  } finally {
    await google(`${base}/${id}`, SCOPES.publisher, { method: 'DELETE' }).catch(() => undefined);
  }
}

/** Daily installs from the monthly installs overview reports in the Play Console Cloud Storage bucket. */
export async function androidDailyInstalls(packageName: string, days: number): Promise<AndroidDailyInstalls[]> {
  const { config } = await account();
  const bucket = bucketName(config);
  if (!bucket) throw new HttpError(400, 'Add the developer ID in Integrations → Google Play to see installs');
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const months = new Set<string>();
  for (let t = Date.now() - days * 86_400_000; t <= Date.now(); t += 86_400_000) months.add(new Date(t).toISOString().slice(0, 7).replace('-', ''));
  const rows = await Promise.all([...months].map(async (month) => {
    const object = encodeURIComponent(`stats/installs/installs_${packageName}_${month}_overview.csv`);
    const response = await google(`https://storage.googleapis.com/storage/v1/b/${bucket}/o/${object}?alt=media`, SCOPES.storage);
    return response.status === 404 ? [] : parsePlayInstallsCsv(decodeReport(Buffer.from(await response.arrayBuffer())));
  }));
  return rows.flat().filter((row) => row.date >= since).sort((a, b) => a.date.localeCompare(b.date));
}
