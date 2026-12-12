import { gunzipSync } from 'node:zlib';
import { getDb } from '../db.ts';
import { loadIntegration } from '../integrations.ts';
import { HttpError } from '../validate.ts';
import { fetchService, mapLimit, recentDates, text } from './http.ts';
import { signJwt } from './jwt.ts';
import { parseIosSalesReport, type IosDailyUnits } from './reports.ts';

const API = 'https://api.appstoreconnect.apple.com';
let cachedToken: { value: string; expires: number; keyId: string } | null = null;

type AscResource = { id: string; type: string; attributes?: Record<string, unknown>; relationships?: Record<string, { data?: { id: string } | null }> };
type AscList = { data: AscResource[]; included?: AscResource[]; meta?: { paging?: { total?: number } } };

async function token(): Promise<string> {
  const config = await loadIntegration('apple');
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken !== null && cachedToken.keyId === config.keyId && cachedToken.expires > now + 60) return cachedToken.value;
  // App Store Connect tokens may live at most 20 minutes.
  const value = signJwt('ES256', { kid: config.keyId ?? '' }, { iss: config.issuerId, iat: now, exp: now + 1200, aud: 'appstoreconnect-v1' }, config.privateKey ?? '');
  cachedToken = { value, expires: now + 1200, keyId: config.keyId ?? '' };
  return value;
}

async function asc(path: string, accept = 'application/json'): Promise<Response> {
  const response = await fetchService('App Store Connect', `${API}${path}`, { headers: { authorization: `Bearer ${await token()}`, accept } });
  if (response.ok || response.status === 404) return response;
  const body = (await response.json().catch(() => null)) as { errors?: Array<{ title?: string; detail?: string }> } | null;
  const detail = body?.errors?.[0]?.detail ?? body?.errors?.[0]?.title ?? `HTTP ${response.status}`;
  throw new HttpError(502, `App Store Connect: ${detail}`);
}

async function ascJson<T>(path: string): Promise<T | null> {
  const response = await asc(path);
  return response.status === 404 ? null : ((await response.json()) as T);
}

export async function testApple(): Promise<string> {
  const list = await ascJson<AscList>('/v1/apps?limit=1');
  return `Connected to App Store Connect. ${list?.meta?.paging?.total ?? 0} app(s) visible to this key.`;
}

export type IosApp = { id: string; name: string; bundleId: string };

export async function findIosApp(bundleId: string): Promise<IosApp | null> {
  const list = await ascJson<AscList>(`/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}&fields[apps]=name,bundleId&limit=1`);
  const app = list?.data[0];
  return app ? { id: app.id, name: text(app.attributes?.name), bundleId: (text(app.attributes?.bundleId) || bundleId) } : null;
}

export type IosBuild = { buildNumber: string; version: string; uploadedAt: string; state: string; expired: boolean };
export type IosVersion = { version: string; state: string };

export async function iosBuilds(appId: string): Promise<IosBuild[]> {
  const list = await ascJson<AscList>(
    `/v1/builds?filter[app]=${appId}&sort=-uploadedDate&limit=8&include=preReleaseVersion&fields[builds]=version,uploadedDate,processingState,expired,preReleaseVersion&fields[preReleaseVersions]=version`,
  );
  const versions = new Map((list?.included ?? []).map((item) => [item.id, text(item.attributes?.version)]));
  return (list?.data ?? []).map((build) => ({
    buildNumber: text(build.attributes?.version),
    version: versions.get(build.relationships?.preReleaseVersion?.data?.id ?? '') ?? '',
    uploadedAt: text(build.attributes?.uploadedDate),
    state: text(build.attributes?.processingState),
    expired: build.attributes?.expired === true,
  }));
}

export async function iosVersions(appId: string): Promise<IosVersion[]> {
  const list = await ascJson<AscList>(`/v1/apps/${appId}/appStoreVersions?limit=3&fields[appStoreVersions]=versionString,appStoreState`);
  return (list?.data ?? []).map((item) => ({ version: text(item.attributes?.versionString), state: text(item.attributes?.appStoreState) }));
}

type CacheDoc = { _id: string; value: IosDailyUnits; fetchedAt: Date };
const cache = () => getDb().collection<CacheDoc>('analyticsCache');

/** Downloads per day from daily sales reports. Reports are published about a day later, so the window ends two days ago. */
export async function iosDailyDownloads(appId: string, days: number): Promise<Array<IosDailyUnits & { date: string }>> {
  const config = await loadIntegration('apple');
  if (!config.vendorNumber) throw new HttpError(400, 'Add the vendor number in Integrations → App Store Connect to see downloads');
  const dates = recentDates(days, 2);
  return mapLimit(dates, 4, async (date) => {
    const key = `ios:${appId}:${date}`;
    const cached = await cache().findOne({ _id: key });
    if (cached) return { date, ...cached.value };
    const response = await asc(
      `/v1/salesReports?filter[frequency]=DAILY&filter[reportType]=SALES&filter[reportSubType]=SUMMARY&filter[version]=1_0&filter[vendorNumber]=${config.vendorNumber}&filter[reportDate]=${date}`,
      'application/a-gzip',
    );
    // 404 means no sales or downloads were recorded that day.
    const value = response.status === 404 ? { downloads: 0, updates: 0 } : parseIosSalesReport(gunzipSync(Buffer.from(await response.arrayBuffer())).toString('utf8'), appId);
    await cache().replaceOne({ _id: key }, { value, fetchedAt: new Date() }, { upsert: true });
    return { date, ...value };
  });
}
