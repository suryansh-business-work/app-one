/** The Support portal's own API (`/api/o/:org/support/...`), the module lists the pages read, and the answers' shapes. */
import { listQuery, moduleApi, orgApi, recordApi, request, withQuery, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';

export const supportApi = (org: string) => `${orgApi(org)}/support`;
const id = (v: string) => encodeURIComponent(v);

/** A module's records (newest first unless `sort` says otherwise), filtered by `filters` and the search box. */
export const listPath = (org: string, module: string, filters: Record<string, string> = {}, q = '', sort?: { field: string; dir: 'asc' | 'desc' }) =>
  withQuery(moduleApi(org, module), listQuery({ q, filters, sort, pageSize: 100 }));
export type { RecordPage };

// ---- settings ----

export type Category = { key: string; label: string; active: boolean; sortOrder: number };
export type SupportSettings = {
  sla: { urgent: number; high: number; medium: number; low: number };
  reopenDays: number;
  utcOffsetMinutes: number;
  problem: { categories: Category[]; question: string; hint: string; minLength: number; screenshots: boolean; maxScreenshots: number };
  learning: {
    maxVideoMb: number;
    formats: string[];
    minSeconds: number;
    maxSeconds: number;
    vertical: boolean;
    thumbnail: boolean;
    description: boolean;
    comments: boolean;
    share: boolean;
    download: boolean;
    save: boolean;
    rating: boolean;
    insights: boolean;
  };
  canEdit: boolean;
};
export const settingsPath = (org: string) => `${supportApi(org)}/settings`;
export const saveSettings = (org: string, body: Record<string, unknown>) => request<SupportSettings>(settingsPath(org), { method: 'PUT', body });

// ---- tickets ----

export type SlaState = 'met' | 'late' | 'overdue' | 'due-soon' | 'on-track' | 'none';
export type TicketDetail = {
  ticket: PortalRecord;
  ticketNo: string;
  replies: PortalRecord[];
  sla: { state: SlaState; dueAt: string | null; firstResponseAt: string | null; hours: number };
  reopen: { days: number; deadline: string | null; expired: boolean };
};
export type NewTicket = {
  subject: string;
  customer: string;
  email: string;
  phone: string;
  channel: string;
  category: string;
  priority: string;
  description: string;
  assignee: string;
};
export const ticketPath = (org: string, ticket: string) => `${supportApi(org)}/tickets/${id(ticket)}`;
export const openTicket = (org: string, body: NewTicket) => request<{ ticket: PortalRecord }>(`${supportApi(org)}/tickets`, { method: 'POST', body });
export const replyToTicket = (org: string, ticket: string, body: { body: string; role: 'agent' | 'note' | 'customer' }) =>
  request<TicketDetail>(`${ticketPath(org, ticket)}/replies`, { method: 'POST', body });
export const setTicketStatus = (org: string, ticket: string, status: string) =>
  request<TicketDetail>(`${ticketPath(org, ticket)}/status`, { method: 'POST', body: { status } });
export const triageTicket = (org: string, ticket: string, body: { priority?: string; category?: string; assignee?: string }) =>
  request<TicketDetail>(`${ticketPath(org, ticket)}/triage`, { method: 'POST', body });
export const reopenTicket = (org: string, ticket: string, reason: string) =>
  request<TicketDetail>(`${ticketPath(org, ticket)}/reopen`, { method: 'POST', body: { reason } });
export const rateTicket = (org: string, ticket: string, body: { rating: number; comment: string }) =>
  request<TicketDetail>(`${ticketPath(org, ticket)}/feedback`, { method: 'POST', body });
export const ticketTranscript = (org: string, ticket: string) => `${ticketPath(org, ticket)}/transcript`;

// ---- callbacks ----

export const requestCallback = (org: string, body: { name: string; phone: string; email: string; reason: string; preferredTime: string | null }) =>
  request<{ callback: PortalRecord }>(`${supportApi(org)}/callbacks`, { method: 'POST', body });
export const callbackOutcome = (org: string, callback: string, body: { action: 'contacted' | 'close'; durationMinutes: number | null; conclusion: string }) =>
  request<{ callback: PortalRecord }>(`${supportApi(org)}/callbacks/${id(callback)}/outcome`, { method: 'POST', body });

// ---- chats ----

export type ChatDetail = { chat: PortalRecord; messages: PortalRecord[]; ticket?: PortalRecord };
export const chatPath = (org: string, chat: string) => `${supportApi(org)}/chats/${id(chat)}`;
export const sendChatMessage = (org: string, chat: string, body: string) =>
  request<ChatDetail>(`${chatPath(org, chat)}/messages`, { method: 'POST', body: { body, role: 'agent' } });
export const chatAction = (org: string, chat: string, action: 'claim' | 'close' | 'read' | 'ticket') =>
  request<ChatDetail>(`${chatPath(org, chat)}/${action}`, { method: 'POST', body: {} });
export const reopenChat = (org: string, chat: string, reason: string) =>
  request<ChatDetail>(`${chatPath(org, chat)}/reopen`, { method: 'POST', body: { reason } });
export const chatTranscript = (org: string, chat: string) => `${chatPath(org, chat)}/transcript`;

// ---- FAQ submissions ----

export const convertQuestion = (org: string, submission: string, body: { question: string; answer: string; category: string; active: boolean }) =>
  request<{ submission: PortalRecord; faq: PortalRecord }>(`${supportApi(org)}/faq-submissions/${id(submission)}/convert`, { method: 'POST', body });
export const ignoreQuestion = (org: string, submission: string) =>
  request<{ submission: PortalRecord }>(`${supportApi(org)}/faq-submissions/${id(submission)}/ignore`, { method: 'POST', body: {} });

// ---- reported problems ----

export const reportProblem = (org: string, body: Record<string, unknown>) =>
  request<{ problem: PortalRecord }>(`${supportApi(org)}/problems`, { method: 'POST', body });
/** Moves a report on with the plain record API (there is nothing more to it). */
export const saveRecord = (org: string, module: string, record: PortalRecord, values: Record<string, unknown>) =>
  request<PortalRecord>(recordApi(org, module, record.id), { method: 'PUT', body: { values: { ...record.values, ...values }, version: record.version } });

// ---- learnings ----

export type LearningInput = {
  title: string;
  description: string;
  topic: string;
  language: string;
  videoUrl: string;
  thumbnail: unknown;
  durationSec: number;
  status: string;
  sortOrder: number;
};
export const createLearning = (org: string, body: LearningInput) => request<{ learning: PortalRecord }>(`${supportApi(org)}/learnings`, { method: 'POST', body });
export const updateLearning = (org: string, learning: string, body: LearningInput & { version: number }) =>
  request<{ learning: PortalRecord }>(`${supportApi(org)}/learnings/${id(learning)}`, { method: 'PUT', body });

export type Metrics = { views: number; plays: number; likes: number; comments: number; saves: number; shares: number; downloads: number; helpful: number; notHelpful: number };
export type Insights = Metrics & {
  from: string;
  to: string;
  published: number;
  total: number;
  uniqueViewers: number;
  completedViews: number;
  completionRate: number;
  helpfulRate: number;
  daily: Array<Metrics & { date: string }>;
  top: Array<Metrics & { id: string; title: string; status: string }>;
  byTopic: Array<{ key: string; label: string; views: number; plays: number }>;
  byLanguage: Array<{ key: string; label: string; views: number; plays: number }>;
};
export const insightsPath = (org: string, from: string, to: string, learning = '') =>
  `${supportApi(org)}/insights?${new URLSearchParams({ from, to, ...(learning ? { learning } : {}) }).toString()}`;

// ---- mail automation ----

export type MailRule = { replyTemplate: string; aiEnabled: boolean; ticketType: string; active: boolean; slaMinHours: number; slaMaxHours: number };
export const saveMailRule = (org: string, mailbox: string, body: MailRule & { version: number }) =>
  request<{ mailbox: PortalRecord }>(`${supportApi(org)}/mailboxes/${id(mailbox)}/rule`, { method: 'PUT', body });
export const previewMail = (org: string, body: { mailbox: string; replyTemplate: string; slaMinHours: number; slaMaxHours: number }) =>
  request<{ text: string; byAi: boolean }>(`${supportApi(org)}/mail/preview`, { method: 'POST', body });

// ---- values ----

export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
