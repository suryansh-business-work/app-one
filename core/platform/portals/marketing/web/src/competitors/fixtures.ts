/** Competitors as the server answers them, for the page tests. */
import type { Board, Competitor, Detail, Scores, Suggestion } from './api.ts';

export const scores = (n: number | null): Scores => ({ reach: n, engagement: n, activity: n, growth: n, reputation: n, web: null });

export const rival = (more: Partial<Competitor> = {}): Competitor => ({
  id: 'c1', rev: 3, name: 'Blue Cafe', own: false, status: 'active', category: 'Cafe', website: 'https://blue.example.com', place: 'Pune',
  accounts: [{ network: 'x', handle: '@blue' }], note: 'Opens early', mapsUrl: 'https://maps.example.com/1', refreshedAt: '2026-12-10T10:00:00Z', problem: '',
  facts: { followers: 12_000, engagement: 3.5, postsPerWeek: 4, growth: 2, rating: 4.4, reviews: 100, pages: 12 },
  parts: scores(70), score: 71.6, rank: 1, ...more,
});

export const us = rival({
  id: 'me', name: 'Acme', own: true, rank: 2, score: 60, accounts: [], website: '', mapsUrl: '', note: '', category: '', place: '', refreshedAt: null,
  facts: { followers: null, engagement: null, postsPerWeek: null, growth: null, rating: null, reviews: null, pages: null },
});

export const suggestion = (more: Partial<Suggestion> = {}): Suggestion => ({
  id: 's1', createdAt: '2026-12-11T10:00:00Z', competitor: 'c1', competitorName: 'Blue Cafe', area: 'social', title: 'Post twice a week', reason: 'They post daily.',
  steps: ['Plan', 'Post'], impact: 'high', effort: 'low', status: 'new', assignee: '', task: '', ...more,
});

export const board = (more: Partial<Board> = {}): Board => ({
  items: [rival(), us, rival({ id: 'c2', name: 'Red Cafe', status: 'archived', rank: null, score: null, parts: scores(null) })],
  own: 'me',
  parts: [
    { id: 'reach', label: 'Reach', weight: 5, own: 60, average: 70, best: 70, bestName: 'Blue Cafe' },
    { id: 'web', label: 'Web presence', weight: 2, own: null, average: null, best: null, bestName: null },
  ],
  changes: [
    { id: 'c1', name: 'Blue Cafe', kind: 'followers', value: 2 }, { id: 'me', name: 'Acme', kind: 'followers', value: -3 },
    { id: 'c1', name: 'Blue Cafe', kind: 'rating', from: 4.1, to: 4.4 }, { id: 'c1', name: 'Blue Cafe', kind: 'pages', value: 1 },
  ],
  openSuggestions: 1,
  refreshedAt: '2026-12-10T10:00:00Z',
  ...more,
});

const figure = { followers: null, engagement: null, postsPerWeek: null, rating: null, reviews: null, pages: null };
export const detail = (more: Partial<Detail> = {}): Detail => ({
  competitor: rival(), average: scores(50), own: scores(60),
  figures: [
    { ...figure, network: 'x', day: '2026-11-10', followers: 100 }, { ...figure, network: 'instagram', day: '2026-12-01', followers: 900 },
    { ...figure, network: 'x', day: '2026-12-10', followers: 120 }, { ...figure, network: 'google', day: '2026-12-10', rating: 4.4, reviews: 100 },
  ],
  pages: [
    { link: 'https://blue.example.com/menu', title: 'Menu', snippet: 'Coffee and cake', firstSeen: '2026-12-10T10:00:00Z' },
    { link: 'https://blue.example.com/about', title: '', snippet: '', firstSeen: '2026-12-10T10:00:00Z' },
  ],
  analyses: [{ id: 'a1', createdAt: '2026-12-11T10:00:00Z', summary: 'Strong on photos.', strengths: ['Good photos'], weaknesses: [], opportunities: ['Open on Sunday'], score: 71.6 }],
  suggestions: [suggestion()],
  ...more,
});
