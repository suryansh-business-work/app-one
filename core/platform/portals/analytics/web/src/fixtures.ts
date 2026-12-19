import type { PortalDefinition } from '@dashapp/platform-ui';
import { renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { vi } from 'vitest';
import portal from '../../portal.json';
import type { Board, Catalog, DashboardData, EventItem, EventListAnswer, Facts, ListedEvent, Origin, ProfileAnswer, Reading, SavedDashboard, Tile, WidgetReading, Window } from './api.ts';

export const definition = portal as PortalDefinition;
export const admin = sessionAs('analytics', 'admin');
export const member = sessionAs('analytics', 'member', 'max@acme.com');
export const API = '/api/o/acme/analytics';
export const M = '/api/o/acme/m';

/** A page of this portal, for an admin unless said otherwise. */
export const show = (ui: ReactElement, session = admin) => renderPage(ui, { definition, session });

export const window2: Window = { from: '2026-12-01T00:00:00Z', to: '2026-12-03T00:00:00Z', days: 2, granularity: 'day', buckets: ['2026-12-01', '2026-12-02'], offset: 0, compare: 'previous' };

export const tile = (key: string, label: string, value: number | null, previous: number | null, format: Tile['format'] = 'number', higherIsBetter = true): Tile => ({ key, label, value, previous, format, higherIsBetter, hint: '' });

export const board = (tiles: Tile[], extra: Partial<Board> = {}): Board => ({ tiles, trends: [], breakdowns: [], table: null, ...extra });

/** A visit that told nothing about where it came from. */
export const unknownOrigin: Origin = { channel: '', source: '', medium: '', campaign: '', term: '', content: '', referrer: '', landing: '', browser: '', os: '', country: '', language: '' };

export const event = (over: Partial<EventItem> = {}): EventItem => ({
  name: 'purchase', at: '2026-12-02T10:00:00Z', actor: 'u-1', userId: 'u-1', deviceId: 'd1', sessionId: 's-42', platform: 'web', appVersion: '',
  screenName: 'Checkout', previousScreen: '', elementId: '', elementName: '', elementType: '', durationMs: null, ...over,
});
/** An event as the explorer lists it. */
export const listed = (over: Partial<ListedEvent> = {}): ListedEvent => ({ ...event(), id: 'e1', path: '/pay', title: 'Pay', elementText: '', targetHref: '', osVersion: '', deviceType: 'mobile', sourceId: 'src', ...over });
export const eventList = (events: ListedEvent[], over: Partial<EventListAnswer> = {}): EventListAnswer => ({ window: window2, total: events.length, more: false, events, ...over });

export const facts: Facts = {
  firstSeen: '2026-11-02T10:00:00Z', lastSeen: '2026-12-02T10:00:00Z', sessions: 3, events: 40, clicks: 12, errors: 1, frustrations: 2, devices: 2,
  platforms: [{ key: 'web', count: 2 }, { key: 'ios', count: 1 }], systems: [{ key: 'iOS', count: 1 }], versions: [], countries: [{ key: 'IN', count: 3 }],
  languages: [{ key: 'hi', count: 3 }], firstChannel: 'email', firstSource: 'newsletter',
};
export const profile: ProfileAnswer = {
  actor: 'u-1',
  signedIn: true,
  facts,
  appTime: {
    todayMs: 0, thisMonthMs: 600_000, lifetimeMs: 1_200_000, lifetimeSessions: 1, lifetimeActiveDays: 1, avgPerActiveDayMs: 600_000, avgSessionMs: 600_000,
    firstDay: '2026-12-02', daily: [{ date: '2026-12-02', timeMs: 600_000, sessions: 1 }],
    monthly: [{ month: '2026-11-01', timeMs: 600_000, sessions: 1, activeDays: 1 }, { month: '2026-12-01', timeMs: 900_000, sessions: 1, activeDays: 1 }], platforms: [],
  },
  sessions: [],
  events: [],
};

/** Catches the files a page saves. */
export function savedFiles(): Blob[] {
  const files: Blob[] = [];
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (file: Blob) => { files.push(file); return 'blob:x'; }, revokeObjectURL: vi.fn() }));
  return files;
}

/** Waits for a toast and closes it: the next one shows only after it. */
export async function toast(text: string | RegExp) {
  const said = (await screen.findByText(text)).closest<HTMLElement>('.MuiAlert-root')!;
  await userEvent.click(said.querySelector('button')!);
}

export const emptyPage = { items: [], total: 0, page: 1, pageSize: 100 };

/** A figure as the server reads it. */
export const reading = (over: Partial<Reading> = {}): Reading => ({
  state: 'ok', label: 'Deals created', format: 'number', higherIsBetter: true, value: 12, previous: 8, buckets: window2.buckets, series: [5, 7], parts: [], since: null, place: null, ...over,
});

export const catalog: Catalog = {
  portals: [{ id: 'crm', name: 'CRM', modules: [
    { id: 'deals', name: 'Deals', fields: [{ key: 'stage', label: 'Stage', options: [{ value: 'won', label: 'Won' }, { value: 'lost', label: 'Lost' }] }, { key: 'open', label: 'Region', options: [] }], numbers: [{ value: 'value', label: 'Value' }] },
    { id: 'notes', name: 'Notes', fields: [], numbers: [] },
  ] }],
  figures: [{ value: 'revenue-collected', label: 'Revenue: collected' }],
  eventSplits: [{ value: 'platform', label: 'Platform' }],
};

export const saved = (over: Partial<SavedDashboard> = {}): SavedDashboard => ({
  id: 'd1', owner: 'asha@acme.com', version: 3, updatedAt: '2026-12-02T10:00:00Z', mayEdit: true, name: 'Sales', description: 'What we sell', days: 30, compare: 'previous',
  sharing: 'private', people: [], mail: { every: '', recipients: [], summary: false },
  widgets: [{ id: 'won', title: 'Deals won', chart: 'line', metric: { source: 'records', portal: 'crm', module: 'deals', measure: 'reached', field: 'stage', value: 'won' } }], ...over,
});

export const widgetReading = (over: Partial<WidgetReading> = {}): WidgetReading => ({ ...reading(), id: 'won', title: 'Deals won', chart: 'line', metric: saved().widgets[0]!.metric, ...over });
export const opened = (over: Partial<DashboardData> = {}): DashboardData => ({ dashboard: saved(), window: window2, widgets: [widgetReading()], notes: [], ...over });
