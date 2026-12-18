import { orgApi } from '@dashapp/platform-ui';

/** How a figure is written: the server's tile formats. Percentages are 0–100, durations milliseconds. */
export type FigureFormat = 'number' | 'currency' | 'percent' | 'duration' | 'seconds' | 'days';

/** What a period is compared with: the one before it, or the same days a year earlier. */
export type Compare = 'previous' | 'year';

export type Window = { from: string; to: string; days: number; granularity: 'day' | 'week' | 'month'; buckets: string[]; offset: number; compare: Compare };

export type Tile = {
  key: string;
  label: string;
  value: number | null;
  previous: number | null;
  format: FigureFormat;
  higherIsBetter: boolean;
  hint: string;
};

export type Line = { key: string; label: string; values: number[] };
export type Trend = { key: string; title: string; format: FigureFormat; buckets: string[]; series: Line[] };
export type Slice = { key: string; label: string; value: number };
export type Breakdown = { key: string; title: string; format: FigureFormat; slices: Slice[] };
export type Table = { title: string; columns: Array<[string, FigureFormat]>; rows: Array<[string, Array<number | null>]> };
export type Board = { tiles: Tile[]; trends: Trend[]; breakdowns: Breakdown[]; table: Table | null };
export type BoardAnswer = { window: Window; board: Board };

export type Count = { key: string; count: number };
export type CountSeries = { buckets: string[]; counts: number[]; people: number[] };

export type Figures = {
  events: number;
  sessions: number;
  activeUsers: number;
  signedInUsers: number;
  screenViews: number;
  clicks: number;
  avgSessionMs: number | null;
  bounceRate: number | null;
  eventsPerSession: number | null;
  errors: number;
};

export type ProductAnswer = {
  window: Window;
  overview: {
    now: Figures;
    before: Figures;
    series: CountSeries;
    sessionsSeries: number[];
    topEvents: Count[];
    topScreens: Count[];
    platforms: Count[];
    versions: Count[];
  };
  tiles: Tile[];
  newUsers: number;
  returningUsers: number;
  truncated: boolean;
};

export type EventRow = { name: string; count: number; people: number; lastAt: string };
export type EventItem = {
  name: string;
  at: string;
  actor: string;
  userId: string | null;
  deviceId: string;
  sessionId: string;
  platform: string;
  appVersion: string;
  screenName: string;
  previousScreen: string;
  elementId: string;
  elementName: string;
  elementType: string;
  durationMs: number | null;
};
export type EventsAnswer = { window: Window; events: EventRow[]; series: CountSeries | null; recent: EventItem[]; truncated: boolean };

/** Where a visit came from and what it was made with; "" is not known. */
export type Origin = Record<'channel' | 'source' | 'medium' | 'campaign' | 'term' | 'content' | 'referrer' | 'landing' | 'browser' | 'os' | 'country' | 'language', string>;

export type SessionItem = {
  sessionId: string;
  userId: string | null;
  deviceId: string;
  actor: string;
  platform: string;
  appVersion: string;
  osVersion: string;
  deviceType: string;
  startedAt: string;
  endedAt: string;
  timeMs: number;
  events: number;
  screenViews: number;
  clicks: number;
  errors: number;
  frustrations: number;
  entryScreen: string;
  exitScreen: string;
} & Origin;
export type SessionsAnswer = { window: Window; total: number; sessions: SessionItem[] };
export type SessionAnswer = { session: SessionItem; events: EventItem[] };

export type ScreenRow = {
  screenName: string;
  views: number;
  uniqueUsers: number;
  avgTimeMs: number | null;
  totalTimeMs: number;
  entries: number;
  exits: number;
  exitRate: number;
  bounceRate: number;
};
export type ScreenDetail = {
  screenName: string;
  views: number;
  avgTimeMs: number | null;
  series: CountSeries;
  previousScreens: Count[];
  nextScreens: Count[];
  elements: Count[];
  platforms: Count[];
};
export type ScreensAnswer = { window: Window; screens: ScreenRow[]; detail: ScreenDetail | null; truncated: boolean };

export type ElementRow = {
  key: string;
  elementId: string;
  elementName: string;
  elementType: string;
  screenName: string;
  clicks: number;
  uniqueUsers: number;
  repeatClicks: number;
  screenViews: number;
  ctr: number | null;
};
export type ElementsAnswer = { window: Window; elements: ElementRow[]; series: CountSeries; truncated: boolean };

export type FunnelStep = { kind: string; value: string };
export type FunnelResult = {
  entered: number;
  conversionFromPrevious: number | null;
  conversionFromStart: number | null;
  dropped: number;
  medianMsFromPrevious: number | null;
};
export type FunnelAnswer = { window: Window; steps: FunnelStep[]; result: FunnelResult[]; truncated: boolean };

export type CohortRow = { cohort: string; size: number; retained: Array<number | null> };
export type RetentionAnswer = { window: Window; retention: { offsets: number[]; rows: CohortRow[]; average: Array<number | null> }; truncated: boolean };

export type TimeShare = { key: string; timeMs: number };
export type TimeSpentUser = {
  actor: string;
  totalTimeMs: number;
  activeDays: number;
  sessions: number;
  avgDailyMs: number | null;
  avgSessionMs: number | null;
  lastSeenAt: number;
};
export type TimeSpentAnswer = {
  window: Window;
  timeSpent: {
    totalTimeMs: number;
    sessions: number;
    activeUsers: number;
    activeUserDays: number;
    avgPerUserMs: number | null;
    avgDailyPerUserMs: number | null;
    avgMonthlyPerUserMs: number | null;
    avgSessionMs: number | null;
    avgDaysActive: number | null;
    buckets: string[];
    totalSeries: number[];
    avgDailySeries: number[];
    dailyBands: Count[];
    platforms: TimeShare[];
    users: TimeSpentUser[];
  };
};

export type UserRow = {
  actor: string;
  signedIn: boolean;
  events: number;
  sessions: number;
  firstSeenAt: string;
  lastSeenAt: string;
  lastPlatform: string;
};
export type UsersAnswer = { window: Window; total: number; users: UserRow[]; truncated: boolean };
export type AppTime = {
  todayMs: number;
  thisMonthMs: number;
  lifetimeMs: number;
  lifetimeSessions: number;
  lifetimeActiveDays: number;
  avgPerActiveDayMs: number | null;
  avgSessionMs: number | null;
  firstDay: string | null;
  daily: Array<{ date: string; timeMs: number; sessions: number }>;
  platforms: TimeShare[];
};
export type ProfileAnswer = { actor: string; signedIn: boolean; appTime: AppTime; sessions: SessionItem[]; events: EventItem[] };

export type IngestKey = {
  id: string;
  sourceId: string;
  prefix: string;
  createdBy: string;
  createdAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
  key?: string;
};

export type Dimension = keyof Origin | 'device';
export type Group = {
  key: string;
  visitors: number;
  sessions: number;
  share: number;
  bounceRate: number | null;
  avgTimeMs: number | null;
  goals: number;
  goalRate: number | null;
  value: number;
};
export type TrafficAnswer = {
  window: Window;
  tiles: Tile[];
  series: CountSeries;
  groups: Record<Dimension, Group[]>;
  goalEvents: string[];
  truncated: boolean;
};

export type LiveAnswer = {
  at: string;
  activeNow: number;
  signedIn: number;
  sessions: number;
  perMinute: number[];
  screens: Count[];
  channels: Count[];
  countries: Count[];
  devices: Count[];
  feed: EventItem[];
  truncated: boolean;
};

export type TrackingSettings = {
  collecting: boolean;
  samplePercent: number;
  excludedEvents: string[];
  excludedPaths: string[];
  goalEvents: string[];
  utcOffsetMinutes: number | null;
  retentionDays: number | null;
};

export type AlertState = {
  checkedAt: string | null;
  notifiedAt: string | null;
  status: 'ok' | 'triggered' | 'error' | null;
  value: number | null;
  change: number | null;
  error: string | null;
};
export type CheckAnswer = { status: AlertState['status']; value: number | null; change: number | null; error: string | null; notified: boolean };

export type Schedule = { enabled: boolean; time: string; weekday: number; offset: number };

/** `/api/o/<org>/analytics/<path>`. */
export const analyticsApi = (org: string, path: string) => `${orgApi(org)}/analytics/${path}`;
