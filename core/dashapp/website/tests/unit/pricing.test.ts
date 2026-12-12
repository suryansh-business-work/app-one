import { describe, expect, it } from 'vitest';
import { toolLines, userStops, type ToolLine } from '../../src/data/pricing';
import { RATES } from '../../src/scripts/currency';
import { encodePick } from '../../src/scripts/custom-items';
import {
  applies,
  buildEstimate,
  choicePrice,
  ESTIMATE_NOTE,
  fromInr,
  lineAmount,
  perUserText,
  planSummary,
  rangeText,
  readPlan,
  recapText,
  roundMoney,
  toolsEstimate,
  usersText,
  customAmount,
  customPriceText,
  type Plan,
  type ToolCost,
} from '../../src/scripts/pricing';

const line = (id: string): ToolLine => toolLines.find((l) => l.id === id)!;

// A fixed sample plan with known figures: mobile web and Android, four features, three modules, 2,000 users a month, in rupees.
const NONE = { platforms: [], features: [], modules: [], infra: [] };
const preset: Plan = {
  users: 2_000,
  platforms: ['web', 'android'],
  features: ['Sign-up and login', 'User profiles', 'Payments', 'Push notifications'],
  custom: NONE,
  modules: ['Admin portal', 'Analytics dashboard', 'SMS and OTP'],
  infra: 'shared',
  support: 'none',
  currency: 'INR',
};

describe('readPlan', () => {
  it('reads every field and keeps the platform order fixed', () => {
    const d = new FormData();
    d.set('users', '3');
    for (const p of ['watch', 'android', 'web', 'desktop']) d.append('platforms', p);
    for (const f of ['Payments', 'Sign-up and login', 'Teleport']) d.append('features', f);
    for (const c of ['  Loyalty   points ', 'loyalty points', '', 'Video calls']) d.append('custom-features', c);
    d.append('custom-platforms', encodePick({ name: 'Kiosk', price: { amount: 500, currency: 'USD' } }));
    d.append('custom-infra', encodePick({ name: 'CDN', price: null }));
    d.append('modules', 'CRM portal');
    d.set('infra', 'dedicated');
    d.set('support', 'growth');
    d.set('currency', 'EUR');
    expect(readPlan(d)).toEqual({
      users: userStops[3],
      platforms: ['web', 'android', 'watch'],
      features: ['Sign-up and login', 'Payments'],
      custom: {
        platforms: [{ name: 'Kiosk', price: { amount: 500, currency: 'USD' } }],
        features: [{ name: 'Loyalty points', price: null }, { name: 'Video calls', price: null }],
        modules: [],
        infra: [{ name: 'CDN', price: null }],
      },
      modules: ['CRM portal'],
      infra: 'dedicated',
      support: 'growth',
      currency: 'EUR',
    });
  });

  it('falls back to the defaults for missing or unknown values', () => {
    const empty = readPlan(new FormData());
    expect(empty).toEqual({ users: 2_000, platforms: [], features: [], custom: NONE, modules: [], infra: 'shared', support: 'none', currency: 'USD' });
    for (const users of ['x', '-1', '1.5', String(userStops.length)]) {
      const d = new FormData();
      d.set('users', users);
      d.set('infra', 'moon');
      d.set('currency', 'XYZ');
      expect(readPlan(d)).toMatchObject({ users: 2_000, infra: 'shared', currency: 'USD' });
    }
    const first = new FormData();
    first.set('users', '0');
    expect(readPlan(first).users).toBe(500);
  });
});

describe('money text', () => {
  it('rounds to a step that suits the size', () => {
    expect(roundMoney(8.25)).toBe(8);
    expect(roundMoney(764)).toBe(760);
    expect(roundMoney(1_234)).toBe(1_200);
    expect(roundMoney(12_345)).toBe(12_500);
    expect(roundMoney(123_456)).toBe(125_000);
  });

  it('converts rupee prices into the chosen currency', () => {
    expect(fromInr(60_000, 'INR')).toBe(60_000);
    expect(fromInr(60_000, 'USD')).toBe(roundMoney(60_000 / RATES['INR']!));
  });

  it('formats ranges and per-user amounts in the chosen currency', () => {
    expect(rangeText({ low: 800, high: 800 }, 'INR')).toBe('₹800');
    expect(rangeText({ low: 1_55_000, high: 1_95_000 }, 'INR')).toBe('₹1,55,000 – ₹1,95,000');
    expect(rangeText({ low: 1_700, high: 2_100 }, 'USD')).toBe('$1,700 – $2,100');
    expect(rangeText({ low: 10, high: 20 }, 'EUR')).toBe('€10 – €20');
    expect(perUserText({ low: 1.4, high: 5.75 }, 'INR')).toBe('₹1.40 – ₹5.75 per user');
    expect(usersText(200_000)).toBe('2,00,000');
  });

  it('prices a choice card, one-time or per month', () => {
    expect(choicePrice(5_000, 'INR')).toBe('+₹5,000');
    expect(choicePrice(0, 'INR')).toBe('Included');
    expect(choicePrice(15_000, 'INR', 'month')).toBe('₹15,000 / month');
    expect(choicePrice(0, 'USD', 'month')).toBe('Free');
    expect(choicePrice(5_000, 'USD')).toBe(`+$${fromInr(5_000, 'USD')}`);
  });
});

describe('tool lines', () => {
  it('link every provider to its official pricing page', () => {
    for (const l of toolLines) {
      expect(l.vendors.length, l.id).toBeGreaterThan(0);
      for (const v of l.vendors) expect(v.url, v.name).toMatch(/^https:\/\/[a-z0-9.-]+\.[a-z]+\//);
    }
  });

  it('carry the store fees as Apple and Google list them', () => {
    expect(line('apple').vendors[0]).toEqual({ name: 'Apple Developer Program', url: 'https://developer.apple.com/', price: 'US$99, paid up front, renews yearly' });
    expect(line('apple').setup).toEqual({ low: 99, high: 99 });
    expect(line('apple').fixed).toEqual({ low: 0, high: 0 });
    expect(line('google-play').vendors[0]).toEqual({ name: 'Google Play Console', url: 'https://developer.android.com/', price: 'US$25 one time' });
    expect(line('google-play').setup).toEqual({ low: 25, high: 25 });
  });
});

describe('own prices', () => {
  it('converts a visitor price into the plan currency, or says it is priced in the meeting', () => {
    // Typed in the shown currency: kept exactly, not rounded like converted figures.
    expect(customAmount({ amount: 1_234, currency: 'INR' }, 'INR')).toBe(1_234);
    expect(customAmount({ amount: 10, currency: 'USD' }, 'INR')).toBe(roundMoney(10 * RATES['INR']!));
    expect(customPriceText({ amount: 1_500, currency: 'INR' }, 'INR')).toBe('+₹1,500');
    expect(customPriceText(null, 'USD')).toBe('priced in the meeting');
  });
});

describe('applies', () => {
  const none = { platforms: [], features: [], modules: [], infra: 'dedicated' as const };

  it('always counts a line with no condition', () => {
    expect(applies(line('cicd'), none)).toBe(true);
  });

  it('counts a line when any of its conditions is met', () => {
    expect(applies(line('payments'), { ...none, features: ['Payments'] })).toBe(true);
    expect(applies(line('sms'), { ...none, modules: ['SMS and OTP'] })).toBe(true);
    expect(applies(line('apple'), { ...none, platforms: ['ios'] })).toBe(true);
    expect(applies(line('hosting-shared'), { ...none, infra: 'shared' })).toBe(true);
  });

  it('leaves a line out when nothing in the plan needs it', () => {
    for (const id of ['payments', 'sms', 'apple', 'google-play', 'hosting-shared']) expect(applies(line(id), none)).toBe(false);
  });
});

describe('toolsEstimate', () => {
  it('prices each line for the plan in rupees and adds them up', () => {
    const t = toolsEstimate(preset);
    expect(t.lines.map((l) => l.line.id)).toEqual(['hosting-shared', 'cicd', 'dns', 'google-play', 'app-builds', 'sms', 'payments']);
    expect(t.lines[0]!.cost).toEqual({ low: 840, high: 1_600 });
    expect(t.lines[5]!.cost).toEqual({ low: 800, high: 1_800 });
    expect(t.total).toEqual({ low: 2_800, high: 11_500 });
    expect(t.setup).toEqual({ low: 2_300, high: 2_300 });
    expect(t.perUser).toEqual({ low: 1.4, high: 5.75 });
  });

  it('prices the same plan in US dollars from each provider’s own currency', () => {
    const t = toolsEstimate({ ...preset, currency: 'USD' });
    const by = (id: string) => t.lines.find((l) => l.line.id === id)!;
    expect(by('cicd').cost).toEqual({ low: 12, high: 48 });
    expect(by('google-play').setup).toEqual({ low: 25, high: 25 });
    expect(t.total).toEqual({ low: 31, high: 120 });
  });

  it('grows with traffic', () => {
    const t = toolsEstimate({ ...preset, users: 200_000, features: [...preset.features, 'Photo and file uploads'] });
    expect(t.total).toEqual({ low: 97_000, high: 270_000 });
  });

  it('shows a usage note, a monthly range, a one-time fee or both', () => {
    const t = toolsEstimate(preset);
    const by = (id: string) => t.lines.find((l) => l.line.id === id)!;
    expect(lineAmount(by('payments'), 'INR')).toBe('2% + GST per payment');
    expect(lineAmount(by('cicd'), 'INR')).toBe('₹1,100 – ₹4,400 / month');
    expect(lineAmount(by('google-play'), 'INR')).toBe('₹2,300 up front');
    const both: ToolCost = { line: line('google-play'), cost: { low: 10, high: 10 }, setup: { low: 25, high: 25 } };
    expect(lineAmount(both, 'USD')).toBe('$10 / month + $25 up front');
    expect(lineAmount({ line: line('payments'), cost: { low: 0, high: 500 }, setup: { low: 0, high: 0 } }, 'INR')).toBe('₹0 – ₹500 / month');
  });
});

describe('buildEstimate', () => {
  it('lists the priced items, the range and the launch plan', () => {
    const b = buildEstimate(preset);
    expect(b.items.map((i) => i.label)).toEqual([
      'Core platform',
      'Mobile web',
      'Android',
      'User profiles',
      'Payments',
      'Push notifications',
      'Analytics dashboard',
      'SMS and OTP',
    ]);
    expect(b.subtotal).toBe(171_000);
    expect(b.price).toEqual({ low: 155_000, high: 195_000 });
    expect(b.support).toBe(0);
    expect(b.launch).toEqual([
      { name: 'Mobile web (mWeb)', time: '30 days + 1 day: live on your domain' },
      { name: 'Android', time: '30 days + Google Play review: set by Google' },
    ]);
    expect(b.overLimit).toBe(false);
    expect(b.inMeeting).toEqual([]);
    // Own features without a price add nothing to the price, but they do count towards one release.
    const names = ['A', 'B', 'C', 'D', 'E'].map((name) => ({ name, price: null }));
    const own = buildEstimate({ ...preset, custom: { ...NONE, features: names } });
    expect(own.price).toEqual(b.price);
    expect(own.inMeeting).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(own.overLimit).toBe(true);
  });

  it('adds the visitor’s own priced items to the build price, each after its section, in the plan’s currency', () => {
    const b = buildEstimate({
      ...preset,
      platforms: ['web', 'tv', 'watch'],
      custom: {
        platforms: [{ name: 'Kiosk', price: { amount: 20_000, currency: 'INR' } }],
        features: [{ name: 'Loyalty points', price: { amount: 100, currency: 'USD' } }, { name: 'Video calls', price: null }],
        modules: [{ name: 'Tally sync', price: { amount: 5_000, currency: 'INR' } }],
        infra: [{ name: 'CDN', price: { amount: 3_000, currency: 'INR' } }],
      },
    });
    expect(b.items.map((i) => i.label)).toEqual([
      'Core platform', 'Mobile web', 'TV', 'Watch', 'Kiosk',
      'User profiles', 'Payments', 'Push notifications', 'Loyalty points',
      'Analytics dashboard', 'SMS and OTP', 'Tally sync', 'CDN',
    ]);
    expect(b.items.find((i) => i.label === 'Loyalty points')!.amount).toBe(customAmount({ amount: 100, currency: 'USD' }, 'INR'));
    expect(b.items.find((i) => i.label === 'TV')!.amount).toBe(40_000);
    expect(b.subtotal).toBe(b.items.reduce((s, i) => s + i.amount, 0));
    expect(b.inMeeting).toEqual(['Video calls']);
    expect(b.launch).toEqual([
      { name: 'Mobile web (mWeb)', time: '30 days + 1 day: live on your domain' },
      { name: 'TV', time: 'Planned in the meeting' },
      { name: 'Watch', time: 'Planned in the meeting' },
      { name: 'Kiosk', time: 'Planned in the meeting' },
    ]);
  });

  it('converts every item into the chosen currency', () => {
    const b = buildEstimate({ ...preset, currency: 'USD', support: 'care' });
    expect(b.items[0]).toEqual({ label: 'Core platform', amount: fromInr(60_000, 'USD') });
    expect(b.subtotal).toBe(b.items.reduce((s, i) => s + i.amount, 0));
    expect(b.support).toBe(fromInr(15_000, 'USD'));
  });

  it('adds a dedicated server, the support plan and the scope warning', () => {
    const many: Plan = {
      ...preset,
      infra: 'dedicated',
      support: 'care',
      features: ['Sign-up and login', 'User profiles', 'Search and filters', 'Booking and scheduling', 'Payments', 'Chat and messaging', 'Push notifications', 'Maps and location', 'Reviews and ratings'],
    };
    const b = buildEstimate(many);
    expect(b.items.at(-1)).toEqual({ label: 'Dedicated server', amount: 15_000 });
    expect(b.support).toBe(15_000);
    expect(b.overLimit).toBe(true);
  });
});

describe('recapText', () => {
  it('repeats the choices in one line', () => {
    expect(recapText(preset)).toBe('Mobile web, Android · 4 features · 2,000 monthly users');
    expect(recapText({ ...preset, platforms: [], features: ['Payments'], users: 500 })).toBe('No platform yet · 1 feature · 500 monthly users');
    const own = { ...NONE, platforms: [{ name: 'Kiosk', price: null }], features: [{ name: 'Loyalty points', price: null }] };
    expect(recapText({ ...preset, custom: own })).toBe('Mobile web, Android, Kiosk · 5 features · 2,000 monthly users');
  });
});

describe('planSummary', () => {
  it('writes the plan as plain text for the meeting request, starting with the estimate note', () => {
    expect(planSummary(preset)).toBe(
      [
        `${ESTIMATE_NOTE} Amounts in INR.`,
        'DashApp build: ₹1,55,000 – ₹1,95,000, one time',
        'Platforms: Mobile web, Android',
        'Features: Sign-up and login, User profiles, Payments, Push notifications',
        'Business modules: Admin portal, Analytics dashboard, SMS and OTP',
        'Infrastructure: Shared server',
        'Support: No plan',
        'Tools, billed to you: ₹2,800 – ₹11,500/month + ₹2,300 up front at 2,000 monthly users',
        '- Hosting (shared): ₹840 – ₹1,600 / month',
        '- CI/CD & code quality: ₹1,100 – ₹4,400 / month',
        '- Domain & DNS: ₹93 – ₹1,900 / month',
        '- Google Play Console: ₹2,300 up front',
        '- App builds & updates: ₹0 – ₹1,800 / month',
        '- SMS & OTP: ₹800 – ₹1,800 / month',
        '- Payments: 2% + GST per payment',
      ].join('\n'),
    );
  });

  it('names the currency and rate date, the support plan, and says none for empty choices', () => {
    const text = planSummary({ ...preset, platforms: [], features: [], modules: [], support: 'growth', currency: 'USD' });
    expect(text).toMatch(/Amounts in USD, converted at the rates of \d{4}-\d{2}-\d{2}\./);
    expect(text).toContain('Platforms: none');
    expect(text).toContain('Features: none');
    expect(text).not.toContain('(own:');
    const own = planSummary({
      ...preset,
      custom: {
        platforms: [{ name: 'Kiosk', price: null }],
        features: [{ name: 'Loyalty points', price: { amount: 5_000, currency: 'INR' } }, { name: 'Video calls', price: null }],
        modules: [{ name: 'Tally sync', price: null }],
        infra: [{ name: 'CDN', price: { amount: 3_000, currency: 'INR' } }],
      },
    });
    expect(own).toContain('Platforms: Mobile web, Android, Kiosk (own: priced in the meeting)\n');
    expect(own).toContain('Features: Sign-up and login, User profiles, Payments, Push notifications, Loyalty points (own: +₹5,000), Video calls (own: priced in the meeting)\n');
    expect(own).toContain('Business modules: Admin portal, Analytics dashboard, SMS and OTP, Tally sync (own: priced in the meeting)\n');
    expect(own).toContain('Infrastructure: Shared server, CDN (own: +₹3,000)\n');
    expect(text).toContain('Business modules: none');
    expect(text).toContain(`Support: Growth, $${fromInr(45_000, 'USD')}/month`);
    expect(text).toMatch(/Tools, billed to you: \$\d+ – \$\d+\/month at 2,000/);
  });
});
