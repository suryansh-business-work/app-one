/** Social accounts, comments, chats and mentions on the server, with the networks behind them. */
import { formatDateTime, orgApi, request, type PortalRecord } from '@dashapp/platform-ui';

export type Can = { reply: boolean; hide: boolean; remove: boolean; message: boolean; private: boolean; mentions: boolean; hashtags: boolean };
export type Account = {
  connection: string; network: string; name: string; handle: string; url: string; picture: string; label: string;
  followers: number | null; posts: number | null; status: string; error: string; can: Can; synced: number | null;
  webhooks: { possible: boolean; address: boolean; signed: boolean; lastAt: string | null };
};
export type Accounts = { accounts: Account[]; canManage: boolean };
export type NetworkPost = { id: string; text: string; url: string; at: number; likes: number | null; comments: number | null; shares: number | null; views: number | null };

export type Action = {
  id: string; kind: string; state: string; source: string; ruleName: string; network: string; to: string; about: string; text: string; picture: string;
  due: number; sent: number | null; error: string; createdAt: string;
};
export type Actions = { actions: Action[]; counts: Record<'waiting' | 'scheduled' | 'sent' | 'failed' | 'skipped' | 'rejected', number> };
export type CommentInfo = {
  connected: boolean; text?: string; account?: string | null; decided?: string | null; post?: NetworkPost | null;
  can?: { reply: boolean; hide: boolean; remove: boolean; private: boolean }; actions: Action[];
};

export type Automation = {
  read: boolean; answer: boolean; rules: boolean; accounts: string[]; approve: boolean; sentiments: string[]; hide: boolean;
  daily: number; gap: number; maxAge: number; delay: number; quietOn: boolean; quietFrom: number; quietTo: number; offset: number;
  hold: string[]; stop: string[]; guidelines: string; late: boolean; since: number; version: number;
};
export type AutomationView = { settings: Automation; accounts: Account[]; canManage: boolean; reading: { error: string; at: number } };
export type RuleInput = { name: string; on: boolean; trigger: string; words: string[]; exact: boolean; action: string; text: string; accounts: string[]; approve: boolean };
export type Rule = RuleInput & { id: string; rev: number; sentThisWeek: number };
export type SavedInput = { title: string; text: string; picture: string };
export type Saved = SavedInput & { id: string; rev: number };

export type Chat = {
  id: string; connection: string; network: string; name: string; handle: string; picture: string; lastText: string; lastAt: number; unread: number;
  waiting: number | null; status: string; assignee: string | null; lead: string | null; leadReason: string; stopped: boolean;
};
export type Message = { id: string; text: string; files: Array<{ kind: string; url: string }>; out: boolean; at: number; sender: string; auto: string };
export type Thread = {
  chat: Chat; messages: Message[]; more: boolean; pending: Action[]; window: 'open' | 'late' | 'closed'; account: string | null; ready: boolean; limit: number;
};
export type ChatPage = { chats: Chat[]; total: number; pageSize: number };
export type ChatCounts = { open: number; unread: number; unreadMessages: number; waiting: number; hot: number; mine: number };
export type ChatOverview = {
  all: ChatCounts; accounts: Array<ChatCounts & { connection: string; network: string; name: string; ready: boolean }>;
  replyMinutes: number | null; replies: number; longest: Chat[];
};
export type ChatChange = { read?: boolean; status?: string; assignee?: string; lead?: string; stopped?: boolean };
export type Drafts = { replies: string[]; lead: string; reason: string };

export type Mention = { id: string; network: string; kind: string; text: string; author: string; url: string; picture: string; likes: number | null; comments: number | null; at: number; done: boolean };
export type Mentions = { mentions: Mention[]; total: number; pageSize: number; accounts: Account[] };
export type Hashtag = { id: string; tag: string; connection: string; state: string; error: string; asked: number; posts: Mention[] };

const enc = encodeURIComponent;
const post = <T>(path: string, body: unknown = {}) => request<T>(path, { method: 'POST', body });
export const social = (org: string, part: string) => `${orgApi(org)}/social/${part}`;
export const syncAccount = (org: string, id: string) => post<unknown>(social(org, `accounts/${enc(id)}/sync`));
export const accountPosts = (org: string, id: string) => social(org, `accounts/${enc(id)}/posts`);
export const saveAutomation = (org: string, body: Automation) => request<AutomationView>(social(org, 'automation'), { method: 'PUT', body });
export const saveRule = (org: string, rule: Rule | null, data: RuleInput) => post<Rule>(social(org, 'rules'), { id: rule?.id, rev: rule?.rev, data });
export const saveReply = (org: string, reply: Saved | null, data: SavedInput) => post<Saved>(social(org, 'replies'), { id: reply?.id, rev: reply?.rev, data });
export const removeFrom = (org: string, list: 'rules' | 'replies', id: string) => request<unknown>(social(org, `${list}/${enc(id)}`), { method: 'DELETE' });
export const decideAction = (org: string, id: string, yes: boolean, text?: string) => post<Action>(social(org, `actions/${enc(id)}/decide`), { yes, text });

const comment = (org: string, id: string, part: string) => `${orgApi(org)}/inbox/${enc(id)}/${part}`;
export const commentPath = (org: string, id: string) => comment(org, id, 'social');
export const replyTo = (org: string, id: string, text: string, inPrivate: boolean) =>
  post<{ item: PortalRecord }>(comment(org, id, 'reply'), inPrivate ? { text, private: true } : { text });
export const moderate = (org: string, id: string, action: string) => post<{ item: PortalRecord }>(comment(org, id, 'moderate'), { action });
export const readWithAi = (org: string, ids: string[]) => post<{ read: number }>(`${orgApi(org)}/inbox/read`, { ids });

export const chatsPath = (org: string) => `${orgApi(org)}/chats`;
export const chatPath = (org: string, id: string) => `${chatsPath(org)}/${enc(id)}`;
export const changeChat = (org: string, id: string, body: ChatChange) => post<Chat>(chatPath(org, id), body);
export const sendMessage = (org: string, id: string, body: { text: string; picture: string }) => post<Action>(`${chatPath(org, id)}/send`, body);
export const draftReplies = (org: string, id: string, hint: string) => post<Drafts>(`${chatPath(org, id)}/draft`, { hint });
export const readAllChats = (org: string) => post<{ read: number }>(`${chatsPath(org)}/read-all`);

export const mentionsPath = (org: string) => `${orgApi(org)}/mentions`;
export const markMention = (org: string, id: string, done: boolean) => post<Mention>(`${mentionsPath(org)}/${enc(id)}`, { done });
export const hashtagsPath = (org: string) => `${orgApi(org)}/hashtags`;
export const lookUp = (org: string, body: { tag: string; account: string }) => post<Hashtag>(hashtagsPath(org), body);

/** A moment in milliseconds, as people read it. */
export const when = (ms: number): string => formatDateTime(new Date(ms).toISOString());
/** Who an account is, in one line. */
export const accountName = (a: Account): string => a.name || a.handle || a.label;
