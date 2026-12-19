/** Sample answers of the assistant's API for the page tests. */
import type { Action, Article, ChatDetail, LoggedMessage, Message, Note, PersonRow, Settings, SettingsView, Start, ToolRow } from './assistantApi.ts';
import { API } from './fixtures.ts';

/** "GET /api/o/acme/assistant/start" */
export const to = (method: string, part: string) => `${method} ${API}/assistant/${part}`;
export const AT = '2026-12-02T10:00:00Z';

export const start = (over: Partial<Start> = {}): Start => ({
  name: 'Mira', greeting: 'Ask me anything about work.', shut: null, noChanges: null, readTexts: false, keepDays: 180, perDay: 200, waiting: 0,
  features: { knowledge: true, history: true, memory: true, changes: true, undo: true, handover: true, alerts: true, files: true, help: true, checking: false },
  tools: [{ id: 'my-usage', label: 'Your AI usage', about: 'What you used.', changes: false }, { id: 'ask-for-more', label: 'Ask for more', about: 'Asks an admin.', changes: true }], ...over,
});

export const message = (over: Partial<Message> = {}): Message => ({
  id: 'm1', chat: 'c1', question: 'How do I ask for leave?', status: 'answered', answer: 'Write to your manager.', sources: [], tools: [], flags: [], confidence: 0.9, doubt: '', remembered: [],
  tokens: 900, model: 'gpt-4o-mini', askedAt: AT, answeredAt: AT, tookMs: 1200, rating: 0, comment: '', review: '', shared: false, files: [], ...over,
});
export const logged = (over: Partial<LoggedMessage> = {}): LoggedMessage => {
  const { remembered: _, shared: __, files: ___, ...m } = message();
  return { ...m, person: 'asha@acme.com', readable: true, reviewNote: '', ...over };
};
export const hidden = (over: Partial<LoggedMessage> = {}) => logged({ id: 'm2', person: 'ravi@acme.com', readable: false, question: null, answer: null, comment: null, doubt: null, ...over });

export const action = (over: Partial<Action> = {}): Action => ({
  id: 'a1', chat: 'c1', message: 'm1', label: 'Ask for more', summary: 'Ask for 5 USD more.', details: [{ label: 'Amount', value: '$5.00' }], status: 'pending', result: '', canUndo: false, ...over,
});
export const detail = (over: Partial<ChatDetail> = {}): ChatDetail => ({ chat: { id: 'c1', title: 'Leave', createdAt: AT, updatedAt: AT }, messages: [message()], actions: [], handovers: [], ...over });

export const article = (over: Partial<Article> = {}): Article => ({
  id: 'k1', title: 'Leave rules', body: 'Everybody has 24 days.', topic: 'Leave', tags: ['holiday', 'vacation'], status: 'published', audience: [], used: 4, version: 2, createdAt: AT, updatedAt: AT,
  by: 'dev@acme.com', ...over,
});
export const note = (over: Partial<Note> = {}): Note => ({
  id: 'n1', title: 'Holiday week', body: 'The office is closed until Monday.', enabled: true, priority: 80, audience: ['managers', 'field-sales'], startsAt: AT, endsAt: '2026-12-09T10:00:00Z', used: 3, at: AT,
  by: 'dev@acme.com', ...over,
});

const role = { enabled: true, changes: true, perMinute: 10, perDay: 200, instructions: '', blocked: [] as string[] };
export const settings = (over: Partial<Settings> = {}): SettingsView => ({
  settings: {
    name: 'Mira', greeting: 'Ask me.', instructions: '', stopped: false, stopReason: '', changesStopped: false, changesReason: '', features: start().features,
    context: { notes: true, person: true, guide: true, passages: 4, maxChars: 12000 },
    guard: { strict: false, blockClaims: false, blockLinks: false, leaveOut: true, phrases: ['secret recipe'], suspend: true, suspendAfter: 5, suspendWindowMinutes: 60, suspendHours: 24 },
    managers: { ...role }, members: { ...role, blocked: ['ask-for-more'] }, readTexts: false, keepDays: 180, earlier: 6, rounds: 3, maxTokens: 1200, unsureBelow: 0.5, version: 7, ...over,
  },
  rules: [{ id: 'ignore-rules', label: 'Asks to ignore the rules', effect: 'always' }, { id: 'new-role', label: 'Gives the assistant another role', effect: 'flags' }],
});

const on = { on: true, why: null };
export const tools: { items: ToolRow[] } = {
  items: [
    { id: 'my-usage', label: 'Your AI usage', about: 'What you used.', changes: false, managersOnly: false, managers: on, members: on },
    { id: 'ask-for-more', label: 'Ask for more', about: 'Asks an admin.', changes: true, managersOnly: false, managers: on, members: { on: false, why: 'Off for this role' } },
    { id: 'all-usage', label: 'Usage of everybody', about: 'For admins.', changes: false, managersOnly: true, managers: on, members: { on: false, why: 'Managers only' } },
  ],
};
export const person = (over: Partial<PersonRow> = {}): PersonRow => ({
  email: 'asha@acme.com', name: 'Asha Rao', role: 'member', today: 3, perMinute: 10, perDay: 200, shut: null, noChanges: null, suspended: false, rule: null, ...over,
});
