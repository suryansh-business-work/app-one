import { describe, expect, it } from 'vitest';
import {
  BUILDER_STEPS,
  FEATURE_LIMIT,
  IDEA_MAX,
  IDEA_MIN,
  MESSAGE_MAX,
  builderSections,
  composeMessage,
  externalReferrer,
  formatContext,
  launchPlan,
  parseUtm,
  readBuilder,
  scopeNotes,
  stepError,
  withContext,
  type BuilderAnswers,
} from '../../src/scripts/lead';

const answers = (over: Partial<BuilderAnswers> = {}): BuilderAnswers => ({
  idea: 'x'.repeat(200),
  industry: 'Health and fitness',
  platforms: ['web'],
  features: ['Sign-up and login'],
  modules: [],
  audienceType: 'Consumers (B2C)',
  audience: '',
  ...over,
});

describe('parseUtm', () => {
  it('keeps known keys, trims them and caps each at 100 characters', () => {
    const utm = parseUtm(`?utm_source=%20google%20&utm_medium=cpc&utm_campaign=${'c'.repeat(150)}&ref=x&utm_term=`);
    expect(utm).toEqual({ utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'c'.repeat(100) });
  });

  it('returns an empty object when there are none', () => {
    expect(parseUtm('')).toEqual({});
  });
});

describe('externalReferrer', () => {
  it('records other sites by origin only', () => {
    expect(externalReferrer('https://news.example.com/post?id=1', 'dashapp.cloud')).toBe('https://news.example.com');
  });

  it('ignores our own pages, empty and invalid values', () => {
    expect(externalReferrer('https://dashapp.cloud/pricing', 'dashapp.cloud')).toBeNull();
    expect(externalReferrer('', 'dashapp.cloud')).toBeNull();
    expect(externalReferrer('not a url', 'dashapp.cloud')).toBeNull();
  });
});

describe('formatContext', () => {
  it('lists every known value', () => {
    expect(formatContext({ page: '/pricing', cta: 'hero-build', utm: { utm_source: 'g', utm_medium: 'cpc' }, referrer: 'https://x.com' })).toBe(
      'Page: /pricing\nCTA: hero-build\nUTM: utm_source=g, utm_medium=cpc\nReferrer: https://x.com',
    );
  });

  it('leaves out what is unknown', () => {
    expect(formatContext({ page: '/', cta: null, utm: {}, referrer: null })).toBe('Page: /');
  });
});

describe('composeMessage', () => {
  it('joins the title, non-empty sections and attribution', () => {
    expect(composeMessage('T', [['A', ' one '], ['B', '  '], ['C', 'three']], 'Page: /')).toBe('T\n\nA: one\nC: three\n\n--\nPage: /');
  });

  it('shortens the sections, never the title or attribution, to fit the limit', () => {
    const out = composeMessage('Title', [['Idea', 'y'.repeat(5000)]], 'Page: /x');
    expect(out.length).toBe(MESSAGE_MAX);
    expect(out.startsWith('Title\n\nIdea: yyy')).toBe(true);
    expect(out.endsWith('…\n\n--\nPage: /x')).toBe(true);
  });

  it('copes with a limit smaller than the fixed parts', () => {
    expect(composeMessage('Title', [['A', 'b']], 'ctx', 5)).toBe('Title\n\n…\n\n--\nctx');
  });
});

describe('withContext', () => {
  it('sends a too-short message as typed so the server error reaches the field', () => {
    expect(withContext('T', 'Message', ' short ', 'Page: /')).toBe(' short ');
  });

  it('adds the extra sections before the message and the attribution after', () => {
    expect(withContext('Meeting request', 'Message', 'We want an app for clinics', 'Page: /pricing', [['Date', '2026-12-20']])).toBe(
      'Meeting request\n\nDate: 2026-12-20\nMessage: We want an app for clinics\n\n--\nPage: /pricing',
    );
    expect(withContext('T', 'Message', 'long enough message', 'Page: /')).toBe('T\n\nMessage: long enough message\n\n--\nPage: /');
  });
});

describe('stepError', () => {
  it('has seven steps ending with review', () => {
    expect(BUILDER_STEPS).toHaveLength(7);
    expect(BUILDER_STEPS.at(-1)).toBe('review');
  });

  it('checks the idea length', () => {
    expect(stepError('idea', answers({ idea: ` ${'a'.repeat(IDEA_MIN - 1)} ` }))).toMatch(/at least 30/);
    expect(stepError('idea', answers({ idea: 'a'.repeat(IDEA_MAX + 1) }))).toMatch(/under 1500/);
    expect(stepError('idea', answers({ idea: 'a'.repeat(IDEA_MIN) }))).toBeNull();
  });

  it('requires an industry, a platform, a feature and an audience', () => {
    expect(stepError('industry', answers({ industry: '' }))).toMatch(/industry/);
    expect(stepError('industry', answers())).toBeNull();
    expect(stepError('platforms', answers({ platforms: [] }))).toMatch(/platform/);
    expect(stepError('platforms', answers())).toBeNull();
    expect(stepError('features', answers({ features: [] }))).toMatch(/feature/);
    expect(stepError('features', answers())).toBeNull();
    expect(stepError('audience', answers({ audienceType: '' }))).toMatch(/who the app is for/);
    expect(stepError('audience', answers())).toBeNull();
  });

  it('never blocks the optional modules step or the review', () => {
    expect(stepError('modules', answers())).toBeNull();
    expect(stepError('review', answers())).toBeNull();
  });
});

describe('launchPlan', () => {
  it('gives build plus launch time in web, iOS, Android order', () => {
    const plan = launchPlan(['android', 'web', 'ios']);
    expect(plan.map((l) => l.platform)).toEqual(['web', 'ios', 'android']);
    expect(plan.every((l) => l.build === '30 days')).toBe(true);
    expect(plan[0]?.launch).toMatch(/^1 day/);
    expect(plan[1]?.launch).toMatch(/Apple/);
    expect(plan[2]?.launch).toMatch(/Google/);
  });

  it('is empty with no platform', () => {
    expect(launchPlan([])).toEqual([]);
  });
});

describe('scopeNotes', () => {
  it('says nothing about a clear, small web scope', () => {
    expect(scopeNotes(answers())).toEqual([]);
  });

  it('flags a short idea, too many features, payments and each store', () => {
    const many = Array.from({ length: FEATURE_LIMIT + 1 }, (_, i) => (i === 0 ? 'Payments' : `F${i}`));
    const notes = scopeNotes(answers({ idea: 'short idea', features: many, platforms: ['ios', 'android'] }));
    expect(notes).toHaveLength(5);
    expect(notes[0]).toMatch(/few more lines/);
    expect(notes[1]).toMatch(/You picked 9 features/);
    expect(notes[2]).toMatch(/merchant account/);
    expect(notes[3]).toMatch(/Apple Developer/);
    expect(notes[4]).toMatch(/Google Play/);
  });
});

describe('builderSections', () => {
  it('labels every answer and adds the launch plan', () => {
    const s = builderSections(answers({ platforms: ['ios', 'web'], modules: ['Admin portal', 'CRM'], audience: '  yoga studios ' }));
    expect(Object.fromEntries(s)).toMatchObject({
      Industry: 'Health and fitness',
      Platforms: 'iOS, Mobile web',
      Features: 'Sign-up and login',
      'Business modules': 'Admin portal, CRM',
      Audience: 'Consumers (B2C): yoga studios',
      'Launch plan': 'Mobile web (mWeb): build 30 days + launch 1 day: live on your domain; iOS: build 30 days + launch Apple App Store review: set by Apple',
    });
  });

  it('says when no module was chosen and skips an empty audience note', () => {
    const s = Object.fromEntries(builderSections(answers()));
    expect(s['Business modules']).toBe('None chosen');
    expect(s['Audience']).toBe('Consumers (B2C)');
  });
});

describe('readBuilder', () => {
  it('reads text and lists, dropping unknown platforms and files', () => {
    const d = new FormData();
    d.set('idea', 'An idea');
    d.set('industry', 'Retail');
    d.append('platforms', 'web');
    d.append('platforms', 'tv');
    d.append('platforms', 'android');
    d.append('platforms', 'ios');
    d.append('features', 'Chat');
    d.append('features', new Blob(['x']));
    d.append('modules', 'CRM');
    d.set('audienceType', 'Businesses (B2B)');
    d.set('audience', new Blob(['x']));
    expect(readBuilder(d)).toEqual({
      idea: 'An idea',
      industry: 'Retail',
      platforms: ['web', 'android', 'ios'],
      features: ['Chat'],
      modules: ['CRM'],
      audienceType: 'Businesses (B2B)',
      audience: '',
    });
  });
});
