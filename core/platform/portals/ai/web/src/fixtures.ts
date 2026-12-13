/** Sample answers of the AI API for the page tests. */
import { sessionAs } from '@dashapp/platform-ui/testing';
import type { Allowance, Day, FeatureRow, Group, Totals } from './api.ts';

export const admin = sessionAs('ai', 'admin', 'dev@acme.com');
export const member = sessionAs('ai', 'member', 'asha@acme.com');
export const API = '/api/o/acme';

export const totals = (over: Partial<Totals> = {}): Totals => ({
  calls: 120, successCalls: 110, failedCalls: 6, skippedCalls: 4, errorRate: 5, promptTokens: 90000, completionTokens: 30000,
  totalTokens: 120000, costUsd: 3.25, avgDurationMs: 1450, activeUsers: 7, unpricedCalls: 0, ...over,
});

export const days = (n = 3): Day[] => Array.from({ length: n }, (_, i) => ({
  date: `2026-12-0${i + 1}`, calls: i, successCalls: i, failedCalls: 0, skippedCalls: 0, totalTokens: i * 100, costUsd: i * 0.5, avgDurationMs: 900, activeUsers: i ? 1 : 0,
}));

export const group = (key: string, over: Partial<Group> = {}): Group => ({
  key, name: key, calls: 10, skippedCalls: 0, failedCalls: 1, failureRate: 10, totalTokens: 1000, costUsd: 0.5, avgDurationMs: 800, lastAt: '2026-12-02T10:00:00Z', ...over,
});

export const feature = (over: Partial<FeatureRow> = {}): FeatureRow => ({
  id: 'f1', key: 'support.reply', name: 'Support reply', area: 'support', enabled: true, model: 'gpt-4o-mini', description: 'Drafts replies to tickets.',
  whenOff: 'Replies are written by hand.', switchedBy: null, switchedAt: null, version: 1,
  prompts: [{ id: 'p1', title: 'Reply system prompt', role: 'system', edited: true, inLibrary: true }],
  calls: 40, failedCalls: 2, skippedCalls: 1, promptTokens: 3000, completionTokens: 1000, totalTokens: 4000, costUsd: 0.000360, avgDurationMs: 700,
  unpricedCalls: 0, lastCalledAt: '2026-12-02T10:00:00Z', ...over,
});

export const allowance = (over: Partial<Allowance> = {}): Allowance => ({
  scope: 'person', key: 'asha@acme.com', limitUsd: 5, limitTokens: null, bonusUsd: 0, usedUsd: 4.2, usedTokens: 1000, calls: 12, blockedCalls: 0,
  percent: 84, state: 'near', custom: false, note: '', lastAt: '2026-12-02T10:00:00Z', ...over,
});
