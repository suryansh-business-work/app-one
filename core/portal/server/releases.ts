import type { PublicUser } from './auth.ts';
import { androidTracks, type AndroidTrack } from './clients/google.ts';
import { findIosApp, iosBuilds, iosVersions, type IosApp, type IosBuild, type IosVersion } from './clients/apple.ts';
import { ENVIRONMENTS, type Environment } from './catalog/index.ts';
import { dispatchWorkflow, ensureEnvironment, setRepoValues, workflowRuns, type WorkflowRun } from './clients/github.ts';
import { notifySlack } from './clients/slack.ts';
import { getDb } from './db.ts';
import { originRepo } from './git.ts';
import { releaseConfigSchema, releaseTriggerSchema, type ReleaseConfigInput } from './integrationSchemas.ts';
import { isConfigured, maybeLoadIntegration } from './integrations.ts';
import { jobDetail } from './jobs.ts';
import { HttpError, parseInput } from './validate.ts';

/** Every app lives in this repository's apps/ folder and shares these root workflows (.github/workflows). */
export const RELEASE_WORKFLOW = 'apps-release.yml';
export const CI_WORKFLOW = 'apps-ci.yml';
const STORE_KINDS = ['apple', 'google', 'expo', 'github', 'slack'] as const;
type StoreKind = (typeof STORE_KINDS)[number];

/** Each app has its own GitHub environments in the shared repository, for example pet-care-staging. */
export function appEnvironment(slug: string, environment: Environment): string {
  return `${slug}-${environment}`;
}

type ReleaseEvent = { at: Date; by: string; platform: string; track: string; rolloutPercent: number };
type ReleaseDoc = { _id: string; release?: ReleaseConfigInput | null; releaseHistory?: ReleaseEvent[] };

export type ReleaseView = {
  config: ReleaseConfigInput | null;
  defaults: ReleaseConfigInput;
  integrations: Record<StoreKind, boolean>;
  history: Array<Omit<ReleaseEvent, 'at'> & { at: number }>;
};

const configs = () => getDb().collection<ReleaseDoc>('projectConfigs');

/** Suggested identifiers: <prefix>.<slug> from the global GitHub settings, and this repository's GitHub remote. */
export async function releaseDefaults(slug: string): Promise<ReleaseConfigInput> {
  const github = await maybeLoadIntegration('github');
  const slack = await maybeLoadIntegration('slack');
  const prefix = github?.identifierPrefix ?? 'com.example';
  return {
    iosBundleId: `${prefix}.${slug.replaceAll('-', '')}`,
    androidPackage: `${prefix}.${slug.replaceAll('-', '')}`,
    githubRepo: (await originRepo()) ?? `${github?.owner ?? 'owner'}/repository`,
    branch: github?.defaultBranch ?? 'staging',
    slackChannelId: slack?.defaultChannelId ?? '',
  };
}

export async function getRelease(id: string): Promise<ReleaseView> {
  const job = jobDetail(id);
  const doc = await configs().findOne({ _id: job.id });
  const integrations = Object.fromEntries(await Promise.all(STORE_KINDS.map(async (kind) => [kind, await isConfigured(kind)]))) as Record<StoreKind, boolean>;
  return {
    config: doc?.release ?? null,
    defaults: await releaseDefaults(job.slug),
    integrations,
    history: (doc?.releaseHistory ?? []).map((event) => ({ ...event, at: event.at.getTime() })),
  };
}

export async function saveRelease(id: string, body: unknown): Promise<ReleaseView> {
  const job = jobDetail(id);
  await configs().updateOne({ _id: job.id }, { $set: { release: parseInput(releaseConfigSchema, body) } }, { upsert: true });
  return getRelease(id);
}

/** Saves the Slack channel chosen when the app was created, so the release settings start with it. */
export async function initRelease(id: string, slug: string, slackChannelId: string): Promise<void> {
  const defaults = await releaseDefaults(slug);
  await configs().updateOne({ _id: id }, { $set: { release: { ...defaults, slackChannelId: slackChannelId || defaults.slackChannelId } } }, { upsert: true });
}

async function requireRelease(id: string): Promise<ReleaseConfigInput> {
  const release = (await configs().findOne({ _id: jobDetail(id).id }))?.release;
  if (!release) throw new HttpError(400, 'Save the release settings first');
  return release;
}

/**
 * Syncs release values to the shared repository. Store, Expo and Slack credentials are the same for every app, so they
 * are repository secrets and variables. The app's own identifiers go into its <slug>-staging and <slug>-production
 * environments, so apps never overwrite each other's values.
 */
export async function syncRepoSecrets(id: string): Promise<{ secrets: string[]; variables: string[] }> {
  const { slug } = jobDetail(id);
  const release = await requireRelease(id);
  const [apple, google, expo, slack] = await Promise.all((['apple', 'google', 'expo', 'slack'] as const).map((kind) => maybeLoadIntegration(kind)));
  const secrets: Record<string, string> = {};
  const shared: Record<string, string> = {};
  const perApp: Record<string, string> = { IOS_BUNDLE_ID: release.iosBundleId, ANDROID_PACKAGE: release.androidPackage };
  if (expo?.token) secrets.EXPO_TOKEN = expo.token;
  if (slack?.botToken) secrets.SLACK_BOT_TOKEN = slack.botToken;
  if (release.slackChannelId || slack?.defaultChannelId) perApp.SLACK_CHANNEL_ID = release.slackChannelId || slack?.defaultChannelId || '';
  if (apple?.privateKey) {
    secrets.ASC_API_KEY_P8_BASE64 = Buffer.from(apple.privateKey).toString('base64');
    shared.ASC_API_KEY_ID = apple.keyId ?? '';
    shared.ASC_API_ISSUER_ID = apple.issuerId ?? '';
    if (apple.teamId) shared.APPLE_TEAM_ID = apple.teamId;
    const app = await findIosApp(release.iosBundleId).catch(() => null);
    if (app) perApp.ASC_APP_ID = app.id;
  }
  if (google?.serviceAccountJson) secrets.GOOGLE_SERVICE_ACCOUNT_JSON_BASE64 = Buffer.from(google.serviceAccountJson).toString('base64');
  if (Object.keys(secrets).length === 0) throw new HttpError(400, 'Configure at least Expo in Integrations before syncing');
  const repoValues = await setRepoValues(release.githubRepo, secrets, shared);
  await Promise.all(ENVIRONMENTS.map(async (environment) => {
    const name = appEnvironment(slug, environment);
    await ensureEnvironment(release.githubRepo, name, environment === 'production');
    await setRepoValues(release.githubRepo, {}, perApp, name);
  }));
  const envNames = ENVIRONMENTS.map((environment) => appEnvironment(slug, environment)).join(', ');
  return { secrets: repoValues.secrets, variables: [...repoValues.variables, ...Object.keys(perApp).map((name) => `${name} (${envNames})`)] };
}

/** Starts the app's release workflow: test (Play internal testing + TestFlight) or production (Play production + App Store Connect). */
export async function triggerRelease(id: string, body: unknown, user: PublicUser): Promise<{ started: true; repo: string }> {
  const job = jobDetail(id);
  const release = await requireRelease(id);
  const input = parseInput(releaseTriggerSchema, body);
  if (input.track === 'production' && input.confirmName !== job.displayName) {
    throw new HttpError(400, 'confirmName: Type the project name exactly to release to production');
  }
  await dispatchWorkflow(release.githubRepo, RELEASE_WORKFLOW, release.branch, {
    app: job.slug, platform: input.platform, track: input.track, rollout: String(input.rolloutPercent / 100),
  });
  const event: ReleaseEvent = { at: new Date(), by: user.email, platform: input.platform, track: input.track, rolloutPercent: input.rolloutPercent };
  await configs().updateOne({ _id: job.id }, { $push: { releaseHistory: { $each: [event], $position: 0, $slice: 20 } } }, { upsert: true });
  const target = input.track === 'test' ? 'test (Play internal testing / TestFlight)' : `production${input.platform !== 'ios' ? ` at ${input.rolloutPercent}% rollout` : ''}`;
  await notifySlack(release.slackChannelId, `:rocket: ${user.name} started a ${input.platform} ${target} release of *${job.displayName}* from ${release.githubRepo}@${release.branch}.`);
  return { started: true, repo: release.githubRepo };
}

/**
 * This app's runs in the shared repository: releases are named "<slug> → <track>", and CI runs started by the
 * portal's commits carry the app in the Conventional Commit scope, for example "feat(pet-care): …".
 */
export async function releaseRuns(id: string): Promise<{ release: WorkflowRun[] | null; ci: WorkflowRun[] | null; repo: string }> {
  const { slug } = jobDetail(id);
  const release = await requireRelease(id);
  const [releaseList, ciList] = await Promise.all([workflowRuns(release.githubRepo, RELEASE_WORKFLOW, 50), workflowRuns(release.githubRepo, CI_WORKFLOW, 50)]);
  return {
    release: releaseList?.filter((run) => run.title.startsWith(`${slug} `)).slice(0, 10) ?? null,
    ci: ciList?.filter((run) => run.title.includes(`(${slug})`)).slice(0, 10) ?? null,
    repo: release.githubRepo,
  };
}

type Outcome<T> = { data: T; error: null } | { data: null; error: string };
const attempt = async <T>(task: () => Promise<T>): Promise<Outcome<T>> => {
  try {
    return { data: await task(), error: null };
  } catch (error) {
    return { data: null, error: error instanceof Error ? error.message : 'Request failed' };
  }
};

export type BuildInfo = {
  ios: Outcome<{ app: IosApp | null; builds: IosBuild[]; versions: IosVersion[] }>;
  android: Outcome<{ tracks: AndroidTrack[] | null }>;
};

/** Latest builds and store states, read live from App Store Connect and Google Play. Each platform fails independently. */
export async function buildInfo(id: string): Promise<BuildInfo> {
  const release = await requireRelease(id);
  const [ios, android] = await Promise.all([
    attempt(async () => {
      const app = await findIosApp(release.iosBundleId);
      if (!app) return { app: null, builds: [], versions: [] };
      const [builds, versions] = await Promise.all([iosBuilds(app.id), iosVersions(app.id)]);
      return { app, builds, versions };
    }),
    attempt(async () => ({ tracks: await androidTracks(release.androidPackage) })),
  ]);
  return { ios, android };
}

export { requireRelease };
