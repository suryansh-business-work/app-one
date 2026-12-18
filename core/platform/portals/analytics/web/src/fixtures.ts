import type { PortalDefinition } from '@dashapp/platform-ui';
import { renderPage, sessionAs } from '@dashapp/platform-ui/testing';
import type { ReactElement } from 'react';
import portal from '../../portal.json';
import type { Board, Origin, Tile, Window } from './api.ts';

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

export const emptyPage = { items: [], total: 0, page: 1, pageSize: 100 };
