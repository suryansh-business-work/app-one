// The /pricing estimate: what the tools cost (billed to the client by each provider) and what DashApp charges once
// for the MVP, in any currency. Pure functions over the rates in src/data/pricing.ts and the exchange rates in
// src/scripts/currency.ts; the DOM glue is src/ui/planner.ts.
import {
  buildSpread,
  core,
  defaultUserStop,
  featurePrices,
  infras,
  modulePrices,
  platformPrices,
  supportPlans,
  toolLines,
  userStops,
  type FeatureName,
  type InfraId,
  type ModuleName,
  type PlanPlatform,
  type Range,
  type SupportId,
  type ToolLine,
} from '../data/pricing';
import { readPicks, SECTIONS, type CustomPick, type Money, type Section } from './custom-items';
import { convert, DEFAULT_CURRENCY, formatMoney, isCurrency, RATES_DATE } from './currency';
import { FEATURE_LIMIT, launchPlan, type Platform } from './lead';

/** Said wherever a figure is shown: these are estimates, not a quote. */
export const ESTIMATE_NOTE =
  'For reference only, not a final price: allow 20–30% either way. It shows how we work out a price; the final price is agreed in the meeting.';

export interface Plan {
  users: number;
  platforms: PlanPlatform[];
  features: FeatureName[];
  /**
   * What the visitor added in their own words, per section. A priced item is added to the build price; one without
   * a price is priced in the meeting.
   */
  custom: Record<Section, CustomPick[]>;
  modules: ModuleName[];
  infra: InfraId;
  support: SupportId;
  /** ISO 4217 code every amount is shown in. */
  currency: string;
}

const pick = <T extends { id: string }>(list: readonly T[], id: unknown): T => list.find((x) => x.id === id) ?? list[0]!;
const PLATFORM_ORDER: PlanPlatform[] = ['web', 'ios', 'android', 'tv', 'watch'];
const isLaunchPlatform = (p: PlanPlatform): p is Platform => p === 'web' || p === 'ios' || p === 'android';

/** Reads the estimate form. Unknown values are dropped; anything missing falls back to the first option. */
export function readPlan(data: FormData): Plan {
  const stop = Number(data.get('users') ?? Number.NaN);
  const chosen = (key: string) => data.getAll(key);
  const currency = data.get('currency');
  return {
    users: userStops[Number.isInteger(stop) && stop >= 0 && stop < userStops.length ? stop : defaultUserStop]!,
    platforms: PLATFORM_ORDER.filter((p) => chosen('platforms').includes(p)),
    features: (Object.keys(featurePrices) as FeatureName[]).filter((f) => chosen('features').includes(f)),
    custom: Object.fromEntries(SECTIONS.map((s) => [s, readPicks(chosen(`custom-${s}`))])) as Record<Section, CustomPick[]>,
    modules: (Object.keys(modulePrices) as ModuleName[]).filter((m) => chosen('modules').includes(m)),
    infra: pick(infras, data.get('infra')).id,
    support: pick(supportPlans, data.get('support')).id,
    currency: isCurrency(currency) ? currency : DEFAULT_CURRENCY,
  };
}

/** Rounds to a step that suits the size: 1 below 100, 10 below 1,000, 100 below 10,000, 500 below 1 lakh, then 5,000. */
export function roundMoney(n: number): number {
  const step = n < 100 ? 1 : n < 1_000 ? 10 : n < 10_000 ? 100 : n < 1_00_000 ? 500 : 5_000;
  return Math.round(n / step) * step;
}

/** An amount in rupees (DashApp's own prices), converted and rounded for the plan's currency. */
export function fromInr(amount: number, currency: string): number {
  return roundMoney(convert(amount, 'INR', currency));
}

export function rangeText(r: Range, currency: string): string {
  return r.low === r.high ? formatMoney(r.low, currency) : `${formatMoney(r.low, currency)} – ${formatMoney(r.high, currency)}`;
}

const grouping = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

export function usersText(n: number): string {
  return grouping.format(n);
}

/** ₹1.40 – ₹3.80 per user. */
export function perUserText(r: Range, currency: string): string {
  return `${formatMoney(r.low, currency, 2)} – ${formatMoney(r.high, currency, 2)} per user`;
}

/**
 * The price on a choice card, from its rupee price: '+₹5,000', or 'Included' when it costs nothing extra.
 * With `per` it is a recurring price: '₹15,000 / month', or 'Free'.
 */
export function choicePrice(inr: number, currency: string, per?: string): string {
  const amount = formatMoney(fromInr(inr, currency), currency);
  if (per) return inr ? `${amount} / ${per}` : 'Free';
  return inr ? `+${amount}` : 'Included';
}

/** A visitor's own price in the plan's currency: exactly as typed in that currency, else converted and rounded. */
export function customAmount(price: Money, currency: string): number {
  return price.currency === currency ? price.amount : roundMoney(convert(price.amount, price.currency, currency));
}

/** The note on a visitor's own item: '+$500', or 'priced in the meeting'. */
export function customPriceText(price: Money | null, currency: string): string {
  return price ? `+${formatMoney(customAmount(price, currency), currency)}` : 'priced in the meeting';
}

export function applies(line: ToolLine, plan: Pick<Plan, 'platforms' | 'features' | 'modules' | 'infra'>): boolean {
  if (!line.needs) return true;
  const { features = [], modules = [], platforms = [], infra = [] } = line.needs;
  return (
    features.some((f) => plan.features.includes(f)) ||
    modules.some((m) => plan.modules.includes(m)) ||
    platforms.some((p) => plan.platforms.includes(p)) ||
    infra.includes(plan.infra)
  );
}

export interface ToolCost {
  line: ToolLine;
  /** Per month, in the plan's currency. */
  cost: Range;
  /** Paid up front, in the plan's currency; zero when there is nothing to pay up front. */
  setup: Range;
}

export interface ToolsEstimate {
  lines: ToolCost[];
  /** Per month. */
  total: Range;
  /** Paid up front, such as the Apple and Google Play developer fees. */
  setup: Range;
  /** Per user per month, with cents. */
  perUser: Range;
}

const add = (a: Range, b: Range): Range => ({ low: a.low + b.low, high: a.high + b.high });
const ZERO: Range = { low: 0, high: 0 };

/** Running cost of the tools for this plan, by line, in the plan's currency. */
export function toolsEstimate(plan: Plan): ToolsEstimate {
  const k = plan.users / 1_000;
  const money = (n: number, line: ToolLine) => roundMoney(convert(n, line.currency, plan.currency));
  const lines = toolLines
    .filter((line) => applies(line, plan))
    .map((line) => ({
      line,
      cost: { low: money(line.fixed.low + line.perThousand.low * k, line), high: money(line.fixed.high + line.perThousand.high * k, line) },
      setup: line.setup ? { low: money(line.setup.low, line), high: money(line.setup.high, line) } : ZERO,
    }));
  const round = (r: Range): Range => ({ low: roundMoney(r.low), high: roundMoney(r.high) });
  const total = round(lines.reduce((t, l) => add(t, l.cost), ZERO));
  // Up-front fees are a few exact amounts ($99 + $25): their sum is not rounded again.
  const setup = lines.reduce((t, l) => add(t, l.setup), ZERO);
  const perUser = { low: Math.round((total.low / plan.users) * 100) / 100, high: Math.round((total.high / plan.users) * 100) / 100 };
  return { lines, total, setup, perUser };
}

/** The amount for one tool line: per month, plus any up-front fee; usage-priced lines (payments) show their note. */
export function lineAmount(l: ToolCost, currency: string): string {
  if (l.line.note && !l.cost.high) return l.line.note;
  if (!l.setup.high) return `${rangeText(l.cost, currency)} / month`;
  const upFront = `${rangeText(l.setup, currency)} up front`;
  return l.cost.high ? `${rangeText(l.cost, currency)} / month + ${upFront}` : upFront;
}

export interface BuildItem {
  label: string;
  amount: number;
}

export interface BuildEstimate {
  items: BuildItem[];
  subtotal: number;
  price: Range;
  /** Support plan, per month. */
  support: number;
  /** Build and launch time per platform, from the 30-day plan. */
  launch: { name: string; time: string }[];
  /** The visitor's own items without a price: priced in the meeting, so not in `price`. */
  inMeeting: string[];
  /** True when the features are more than one 30-day release usually holds. */
  overLimit: boolean;
}

/** One-time DashApp price for this MVP scope, the launch plan and the monthly support plan, in the plan's currency. */
export function buildEstimate(plan: Plan): BuildEstimate {
  const infra = pick(infras, plan.infra);
  const item = (label: string, inr: number): BuildItem => ({ label, amount: fromInr(inr, plan.currency) });
  // Each section's own priced items follow its listed ones.
  const own = (section: Section): BuildItem[] =>
    plan.custom[section].flatMap((c) => (c.price ? [{ label: c.name, amount: customAmount(c.price, plan.currency) }] : []));
  const items: BuildItem[] = [
    item(core.name, core.build),
    ...plan.platforms.map((p) => item(platformPrices[p].name, platformPrices[p].build)),
    ...own('platforms'),
    ...plan.features.filter((f) => featurePrices[f] > 0).map((f) => item(f, featurePrices[f])),
    ...own('features'),
    ...plan.modules.filter((m) => modulePrices[m] > 0).map((m) => item(m, modulePrices[m])),
    ...own('modules'),
    ...(infra.build > 0 ? [item(infra.name, infra.build)] : []),
    ...own('infra'),
  ];
  const planned = (name: string) => ({ name, time: 'Planned in the meeting' });
  const subtotal = items.reduce((s, i) => s + i.amount, 0);
  return {
    items,
    subtotal,
    price: { low: roundMoney(subtotal * buildSpread.low), high: roundMoney(subtotal * buildSpread.high) },
    support: fromInr(pick(supportPlans, plan.support).monthly, plan.currency),
    launch: [
      ...launchPlan(plan.platforms.filter(isLaunchPlatform)).map((l) => ({ name: l.name, time: `${l.build} + ${l.launch}` })),
      ...plan.platforms.filter((p) => !isLaunchPlatform(p)).map((p) => planned(platformPrices[p].name)),
      ...plan.custom.platforms.map((c) => planned(c.name)),
    ],
    inMeeting: SECTIONS.flatMap((s) => plan.custom[s].filter((c) => !c.price).map((c) => c.name)),
    overLimit: featureCount(plan) > FEATURE_LIMIT,
  };
}

const list = (items: readonly string[], none: string) => items.join(', ') || none;

/** Listed features plus the visitor's own. */
export const featureCount = (plan: Pick<Plan, 'features' | 'custom'>) => plan.features.length + plan.custom.features.length;

const platformNames = (plan: Plan) => [...plan.platforms.map((p) => platformPrices[p].name), ...plan.custom.platforms.map((c) => c.name)];

/** A section's listed choices, then the visitor's own with their price: 'Payments, Loyalty (own: +$500)'. */
function withOwn(listed: readonly string[], own: readonly CustomPick[], currency: string): string[] {
  return [...listed, ...own.map((c) => `${c.name} (own: ${customPriceText(c.price, currency)})`)];
}

/** One line that repeats what was chosen, for the build step. */
export function recapText(plan: Plan): string {
  const platforms = list(platformNames(plan), 'No platform yet');
  const n = featureCount(plan);
  return `${platforms} · ${n} feature${n === 1 ? '' : 's'} · ${usersText(plan.users)} monthly users`;
}

/** The plan as plain text, sent with a meeting request. */
export function planSummary(plan: Plan): string {
  const c = plan.currency;
  const tools = toolsEstimate(plan);
  const build = buildEstimate(plan);
  const support = pick(supportPlans, plan.support);
  return [
    `${ESTIMATE_NOTE} Amounts in ${c}${c === 'INR' ? '' : `, converted at the rates of ${RATES_DATE}`}.`,
    `DashApp build: ${rangeText(build.price, c)}, one time`,
    `Platforms: ${list(withOwn(plan.platforms.map((p) => platformPrices[p].name), plan.custom.platforms, c), 'none')}`,
    `Features: ${list(withOwn(plan.features, plan.custom.features, c), 'none')}`,
    `Business modules: ${list(withOwn(plan.modules, plan.custom.modules, c), 'none')}`,
    `Infrastructure: ${withOwn([pick(infras, plan.infra).name], plan.custom.infra, c).join(', ')}`,
    `Support: ${build.support ? `${support.name}, ${formatMoney(build.support, c)}/month` : support.name}`,
    `Tools, billed to you: ${rangeText(tools.total, c)}/month${tools.setup.high ? ` + ${rangeText(tools.setup, c)} up front` : ''} at ${usersText(plan.users)} monthly users`,
    ...tools.lines.map((l) => `- ${l.line.name}: ${lineAmount(l, c)}`),
  ].join('\n');
}
