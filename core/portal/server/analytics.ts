import { findIosApp, iosDailyDownloads } from './clients/apple.ts';
import { androidDailyInstalls } from './clients/google.ts';
import { requireRelease } from './releases.ts';

type Series<T> = { points: T[]; error: null } | { points: null; error: string };

export type ProjectAnalytics = {
  days: number;
  ios: Series<{ date: string; downloads: number; updates: number }> & { appId: string | null };
  android: Series<{ date: string; installs: number; uninstalls: number; activeDevices: number | null }>;
  generatedAt: number;
};

const message = (error: unknown) => (error instanceof Error ? error.message : 'Request failed');

/** Store analytics for one app. Each platform is fetched independently so one failure does not hide the other. */
export async function projectAnalytics(id: string, days: number): Promise<ProjectAnalytics> {
  const release = await requireRelease(id);
  const [ios, android] = await Promise.all([
    (async (): Promise<ProjectAnalytics['ios']> => {
      try {
        const app = await findIosApp(release.iosBundleId);
        if (!app) return { points: null, error: `No App Store Connect app uses the bundle ID ${release.iosBundleId} yet.`, appId: null };
        return { points: await iosDailyDownloads(app.id, days), error: null, appId: app.id };
      } catch (error) {
        return { points: null, error: message(error), appId: null };
      }
    })(),
    (async (): Promise<ProjectAnalytics['android']> => {
      try {
        return { points: await androidDailyInstalls(release.androidPackage, days), error: null };
      } catch (error) {
        return { points: null, error: message(error) };
      }
    })(),
  ]);
  return { days, ios, android, generatedAt: Date.now() };
}
