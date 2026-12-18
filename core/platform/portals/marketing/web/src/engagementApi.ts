/** Engagement: what customers get inside an app or site of the organization (`/o/:org/engagement/...`). */
import { orgApi, request } from '@dashapp/platform-ui';

const base = (org: string) => `${orgApi(org)}/engagement`;

export type EngagementSummary = {
  devices: number;
  people: number;
  platforms: Array<{ platform: string; count: number }>;
  /** Notifications of the last 30 days. */
  sent: number;
  read: number;
  acted: number;
};
export const summaryPath = (org: string) => `${base(org)}/summary`;

export type NoteAction = { id: string; label: string };
export type Notification = { to: string[]; title: string; body: string; link: string; actions: NoteAction[] };
export const sendNotification = (org: string, body: Notification) => request<{ sent: string[]; leftOut: string[] }>(`${base(org)}/notify`, { method: 'POST', body });

export const appKeyPath = (org: string) => `${base(org)}/app-key`;
export const newAppKey = (org: string) => request<{ key: string }>(appKeyPath(org), { method: 'POST', body: {} });
export const removeDevice = (org: string, id: string) => request<unknown>(`${base(org)}/devices/${encodeURIComponent(id)}/remove`, { method: 'POST', body: {} });

/** "Yes, I'll come" becomes the button id "yes-i-ll-come". */
export const actionId = (label: string): string => label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
