// Lead logic shared by every form on the site: attribution (page, CTA, UTM), message composition within the
// API's 4000-character limit, and the MVP builder's step checks, launch plan and scope notes.
// Pure functions only: the DOM glue lives in src/ui and is covered by the Playwright specs.

export const MESSAGE_MAX = 4000;
export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;

export type Utm = Partial<Record<(typeof UTM_KEYS)[number], string>>;

export interface LeadContext {
  page: string;
  cta: string | null;
  utm: Utm;
  referrer: string | null;
}

/** UTM parameters from a query string, trimmed to 100 characters each. Unknown keys are ignored. */
export function parseUtm(search: string): Utm {
  const params = new URLSearchParams(search);
  const utm: Utm = {};
  for (const key of UTM_KEYS) {
    const value = params.get(key)?.trim();
    if (value) utm[key] = value.slice(0, 100);
  }
  return utm;
}

/** A referrer worth recording: another site's origin, never our own pages. */
export function externalReferrer(referrer: string, ownHost: string): string | null {
  try {
    const url = new URL(referrer);
    return url.host === ownHost ? null : url.origin;
  } catch {
    return null;
  }
}

/** The attribution block appended to every lead, one line per known value. */
export function formatContext(ctx: LeadContext): string {
  const lines = [`Page: ${ctx.page}`];
  if (ctx.cta) lines.push(`CTA: ${ctx.cta}`);
  const utm = Object.entries(ctx.utm).map(([k, v]) => `${k}=${v}`);
  if (utm.length) lines.push(`UTM: ${utm.join(', ')}`);
  if (ctx.referrer) lines.push(`Referrer: ${ctx.referrer}`);
  return lines.join('\n');
}

export type Section = readonly [label: string, value: string];

/**
 * One plain-text message: a title, labelled sections and the attribution block. When the whole would pass
 * the API limit, the sections are shortened (never the title or the attribution) and end with an ellipsis.
 */
export function composeMessage(title: string, sections: readonly Section[], context: string, max = MESSAGE_MAX): string {
  const body = sections
    .filter(([, value]) => value.trim() !== '')
    .map(([label, value]) => `${label}: ${value.trim()}`)
    .join('\n');
  const tail = `\n\n--\n${context}`;
  const head = `${title}\n\n`;
  const room = max - head.length - tail.length;
  const fitted = body.length > room ? `${body.slice(0, Math.max(0, room - 1))}…` : body;
  return `${head}${fitted}${tail}`;
}

/**
 * A visitor's own message with the attribution added. A message under the API's 10-character minimum is sent
 * as typed, so the server's validation error still reaches the field instead of being hidden by the extra lines.
 */
export function withContext(title: string, label: string, message: string, context: string, extra: readonly Section[] = []): string {
  if (message.trim().length < 10) return message;
  return composeMessage(title, [...extra, [label, message]], context);
}

// ---- MVP builder ----

export type Platform = 'android' | 'ios' | 'web';

export interface BuilderAnswers {
  idea: string;
  industry: string;
  platforms: Platform[];
  features: string[];
  modules: string[];
  audienceType: string;
  audience: string;
}

export const BUILDER_STEPS = ['idea', 'industry', 'platforms', 'features', 'modules', 'audience', 'review'] as const;
export type BuilderStep = (typeof BUILDER_STEPS)[number];

export const IDEA_MIN = 30;
export const IDEA_MAX = 1500;

/** Why the visitor cannot leave a step yet, or null when the step is complete. */
export function stepError(step: BuilderStep, a: BuilderAnswers): string | null {
  switch (step) {
    case 'idea': {
      const length = a.idea.trim().length;
      if (length < IDEA_MIN) return `Tell us a little more: at least ${IDEA_MIN} characters.`;
      if (length > IDEA_MAX) return `Keep it under ${IDEA_MAX} characters; we will go deeper in the PRD.`;
      return null;
    }
    case 'industry':
      return a.industry ? null : 'Choose the industry closest to your idea.';
    case 'platforms':
      return a.platforms.length ? null : 'Choose at least one platform.';
    case 'features':
      return a.features.length ? null : 'Choose at least one feature for the first release.';
    case 'modules':
      return null;
    case 'audience':
      return a.audienceType ? null : 'Choose who the app is for.';
    case 'review':
      return null;
  }
}

export interface LaunchLine {
  platform: Platform;
  name: string;
  build: string;
  launch: string;
}

const LAUNCH: Record<Platform, Omit<LaunchLine, 'platform'>> = {
  web: { name: 'Mobile web (mWeb)', build: '30 days', launch: '1 day: live on your domain' },
  ios: { name: 'iOS', build: '30 days', launch: 'Apple App Store review: set by Apple' },
  android: { name: 'Android', build: '30 days', launch: 'Google Play review: set by Google' },
};

/** Build and launch time per chosen platform, web first, then iOS, then Android. */
export function launchPlan(platforms: readonly Platform[]): LaunchLine[] {
  return (['web', 'ios', 'android'] as const).filter((p) => platforms.includes(p)).map((p) => ({ platform: p, ...LAUNCH[p] }));
}

export const FEATURE_LIMIT = 8;

/** Plain rules about the chosen scope. Not AI: each note comes from a fixed check the visitor can see. */
export function scopeNotes(a: BuilderAnswers): string[] {
  const notes: string[] = [];
  if (a.idea.trim().length < 120) {
    notes.push('A few more lines on who uses the app and the one job it must do will speed up the PRD.');
  }
  if (a.features.length > FEATURE_LIMIT) {
    notes.push(`You picked ${a.features.length} features. A 30-day MVP usually proves the idea with ${FEATURE_LIMIT} or fewer; we will choose the first release together.`);
  }
  if (a.features.includes('Payments')) {
    notes.push('Payments need a merchant account with your provider. Its approval can take longer than the build.');
  }
  if (a.platforms.includes('ios')) {
    notes.push('iOS publishing needs an Apple Developer account in your name. Store review time is set by Apple.');
  }
  if (a.platforms.includes('android')) {
    notes.push('Android publishing needs a Google Play developer account. New personal accounts may have to run a closed test before production.');
  }
  return notes;
}

const PLATFORM_NAMES: Record<Platform, string> = { android: 'Android', ios: 'iOS', web: 'Mobile web' };

/** The builder's answers as message sections. */
export function builderSections(a: BuilderAnswers): Section[] {
  const plan = launchPlan(a.platforms)
    .map((l) => `${l.name}: build ${l.build} + launch ${l.launch}`)
    .join('; ');
  return [
    ['Idea', a.idea],
    ['Industry', a.industry],
    ['Platforms', a.platforms.map((p) => PLATFORM_NAMES[p]).join(', ')],
    ['Features', a.features.join(', ')],
    ['Business modules', a.modules.join(', ') || 'None chosen'],
    ['Audience', [a.audienceType, a.audience.trim()].filter(Boolean).join(': ')],
    ['Launch plan', plan],
  ];
}

/** Reads the builder's answers from its form data. Unknown platforms are dropped. */
export function readBuilder(data: FormData): BuilderAnswers {
  const text = (k: string) => {
    const v = data.get(k);
    return typeof v === 'string' ? v : '';
  };
  const list = (k: string) => data.getAll(k).filter((v): v is string => typeof v === 'string');
  return {
    idea: text('idea'),
    industry: text('industry'),
    platforms: list('platforms').filter((p): p is Platform => p === 'android' || p === 'ios' || p === 'web'),
    features: list('features'),
    modules: list('modules'),
    audienceType: text('audienceType'),
    audience: text('audience'),
  };
}
