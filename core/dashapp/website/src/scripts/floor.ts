// The home page "build floor": sixteen bays, one part of an MVP in each. Scrolling walks the 30 days of a build;
// a part's gate lifts and its lamp turns from amber to green on the day it ships. App Store and Play review keep two
// lamps amber after day 30. This file is the data and the maths (unit-tested); src/ui/floor3d.ts draws it.

export type BayKind =
  | 'idea' | 'prd' | 'flows' | 'audience'
  | 'api' | 'database' | 'signin' | 'web'
  | 'payments' | 'booking' | 'chat' | 'analytics'
  | 'ios' | 'android' | 'mweb' | 'launch';

export type BayIcon = 'spark' | 'tag' | 'repeat' | 'users' | 'code' | 'layers' | 'shield' | 'grid' | 'cart' | 'calendar' | 'mail' | 'chart' | 'phone' | 'cloud' | 'rocket';

export interface Bay {
  kind: BayKind;
  name: string;
  desc: string;
  icon: BayIcon;
  /** Point on the build timeline (in days) at which the part ships. */
  day: number;
  /** When it ships, as the site states it elsewhere. */
  when: string;
}

/** Row by row, top to bottom: plan, core, features, launch. */
export const BAYS: Bay[] = [
  { kind: 'idea', name: 'The idea', desc: 'One sentence: who it is for and what it does.', icon: 'spark', day: 0.2, when: 'Day 1' },
  { kind: 'prd', name: 'Signed PRD', desc: 'The agreed scope every later day builds to.', icon: 'tag', day: 0.45, when: 'Day 2' },
  { kind: 'flows', name: 'User flows', desc: 'Every screen and the path between them.', icon: 'repeat', day: 0.7, when: 'Day 3' },
  { kind: 'audience', name: 'Audience', desc: 'The first users the MVP has to win.', icon: 'users', day: 0.93, when: 'Day 4' },
  { kind: 'api', name: 'API', desc: 'The Rust server behind every platform.', icon: 'code', day: 1.8, when: 'Day 8' },
  { kind: 'database', name: 'Database', desc: 'Accounts and product data in one place.', icon: 'layers', day: 2.2, when: 'Day 10' },
  { kind: 'signin', name: 'Sign-in', desc: 'Accounts, sessions and roles.', icon: 'shield', day: 2.9, when: 'Day 13' },
  { kind: 'web', name: 'Web app', desc: 'The product in the browser.', icon: 'grid', day: 3.6, when: 'Day 16' },
  { kind: 'payments', name: 'Payments', desc: 'Deposits, orders or subscriptions.', icon: 'cart', day: 4.3, when: 'Day 19' },
  { kind: 'booking', name: 'Booking', desc: 'Slots, reminders and calendars.', icon: 'calendar', day: 4.6, when: 'Day 20' },
  { kind: 'chat', name: 'Messages', desc: 'Chat, email and push notifications.', icon: 'mail', day: 5, when: 'Day 22' },
  { kind: 'analytics', name: 'Analytics', desc: 'What users do, from the first visit.', icon: 'chart', day: 6, when: 'Day 26' },
  { kind: 'ios', name: 'iOS app', desc: 'Ready on day 30, live when Apple approves.', icon: 'phone', day: 9.8, when: 'Day 30 + App Store review' },
  { kind: 'android', name: 'Android app', desc: 'Ready on day 30, live when Google approves.', icon: 'phone', day: 9.3, when: 'Day 30 + Play review' },
  { kind: 'mweb', name: 'Mobile web', desc: 'Live in every phone browser.', icon: 'cloud', day: 8, when: 'Day 30 + 1' },
  { kind: 'launch', name: 'Launch', desc: 'The MVP goes out to real users.', icon: 'rocket', day: 7, when: 'Day 30' },
];

export const COLUMNS = 4;
/** The build runs from 0 to LAUNCH_T on the timeline; labels show it as BUILD_DAYS calendar days. */
export const LAUNCH_T = 7;
export const BUILD_DAYS = 30;
/** The calendar day shown for a timeline point. A part at 2.2 ships "on day 10", so the counter rounds up. */
export const buildDay = (t: number) => Math.ceil((t * BUILD_DAYS) / LAUNCH_T);
/** The timeline ends here: every part has shipped. */
export const END_DAY = 10;

export interface Step {
  title: string;
  body: string;
}

export const STEPS: Step[] = [
  {
    title: 'Walk the build floor',
    body: 'Sixteen bays, one MVP. Each bay holds one part of your product. While a part waits, its gate is down and its lamp glows amber; when it ships, the gate lifts and the lamp turns green. Scroll to walk the 30 days.',
  },
  {
    title: 'Days 1 to 4: the idea becomes a plan',
    body: 'The idea, a signed PRD, the user flows and the audience come first. Nothing is built until the scope is agreed, so the next 26 days build the right thing.',
  },
  {
    title: 'Days 5 to 22: the build',
    body: 'The API, the database, sign-in and the web app go up first. Then the features your idea needs, such as payments, booking and messages.',
  },
  {
    title: 'Day 30: launch',
    body: 'Analytics are wired in before launch, so you learn from the first user. On day 30 the MVP launches; the mobile web app is live the next day.',
  },
  {
    title: 'Two lamps stay on',
    body: 'iOS and Android are ready on day 30, but Apple and Google review apps on their own clocks. We submit on day 30 and handle the review until both stores approve.',
  },
  {
    title: 'Every lamp is green',
    body: 'Sixteen of sixteen shipped: one codebase live on iOS, Android and the web, in front of real users. This is where validation starts.',
  },
];

/** Timeline day at the start of each step, plus the end; scroll progress moves linearly between them. */
export const STEP_DAYS = [0, 0.1, 1.1, 5.1, 8.1, END_DAY, END_DAY] as const;

export const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
export const smooth = (v: number) => {
  const x = clamp(v);
  return x * x * (3 - 2 * x);
};

/** Scroll progress through the section (0 to 1) from the section's box and the viewport height. */
export function scrollProgress(top: number, height: number, viewport: number): number {
  const travel = height - viewport;
  return travel <= 0 ? 0 : clamp(-top / travel);
}

/** The step being read at a scroll progress. */
export function stepAt(progress: number): number {
  return Math.min(STEPS.length - 1, Math.floor(clamp(progress) * STEPS.length));
}

/** The build day shown at a scroll progress. */
export function dayAt(progress: number): number {
  const p = clamp(progress) * STEPS.length;
  const i = Math.min(STEPS.length - 1, Math.floor(p));
  const from = STEP_DAYS[i] as number;
  const to = STEP_DAYS[i + 1] as number;
  return from + (to - from) * (p - i);
}

/** 0 while a part waits, rising to 1 as it ships (its gate lifts over the last 0.25 day). */
export function shipProgress(day: number, t: number): number {
  return smooth((t - (day - 0.25)) / 0.25);
}

export function shippedCount(t: number): number {
  return BAYS.filter((b) => t >= b.day).length;
}

export function dayLabel(t: number): string {
  if (t >= END_DAY) return 'Live everywhere';
  if (t > LAUNCH_T + 1) return `Day ${BUILD_DAYS} + store review`;
  if (t > LAUNCH_T) return `Day ${BUILD_DAYS} + 1`;
  return `Day ${String(buildDay(t)).padStart(2, '0')} of ${BUILD_DAYS}`;
}

/** Where a bay sits on the wall, in scene units: column and row from its index, centred on the origin. */
export const BAY_W = 2.2;
export const BAY_H = 1.8;
export const BAY_GAP = 0.25;

export function bayPosition(index: number): [x: number, y: number] {
  const col = index % COLUMNS;
  const row = Math.floor(index / COLUMNS);
  const rows = Math.ceil(BAYS.length / COLUMNS);
  return [(col - (COLUMNS - 1) / 2) * (BAY_W + BAY_GAP), ((rows - 1) / 2 - row) * (BAY_H + BAY_GAP)];
}

export type Vec3 = [number, number, number];
export interface Shot {
  pos: Vec3;
  look: Vec3;
}

/** One camera shot per step: wide, the plan row, the build rows, launch, the two store bays, wide again. */
export const SHOTS: Shot[] = [
  { pos: [5.5, 2.5, 17], look: [0, 0, 0] },
  { pos: [-1.8, 5.2, 10.4], look: [0, 2.4, 0] },
  { pos: [2.6, 0.6, 13.2], look: [0, 0, 0] },
  { pos: [3.8, -1.8, 10.6], look: [1, -2.4, 0] },
  { pos: [-3.8, -1.6, 10], look: [-1, -2.4, 0] },
  { pos: [-5.5, 3, 17.5], look: [0, 0, 0] },
];

const mix = (a: Vec3, b: Vec3, k: number): Vec3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** The camera at a scroll progress: each step's shot holds at its middle and eases into the next. */
export function shotAt(progress: number, shots: Shot[] = SHOTS): Shot {
  const p = clamp(progress) * shots.length - 0.5;
  const i = clamp(Math.floor(p), 0, shots.length - 1);
  const a = shots[i] as Shot;
  const b = shots[Math.min(shots.length - 1, i + 1)] as Shot;
  const k = smooth(clamp(p - i));
  return { pos: mix(a.pos, b.pos, k), look: mix(a.look, b.look, k) };
}
