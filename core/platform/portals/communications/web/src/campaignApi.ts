/** The campaigns (server/src/campaigns.rs): one message to a list of people. */
import { orgApi, request } from '@dashapp/platform-ui';
import type { Channel, ChatLook, ComposeBody, EmailLook } from './deskApi.ts';

export type CampaignStatus = 'draft' | 'scheduled' | 'sending' | 'paused' | 'sent' | 'cancelled';
export type CampaignValues = {
  name: string;
  channel: Channel;
  status: CampaignStatus;
  category: string;
  template?: string | null;
  people: number;
  sendAt?: string | null;
  repeatDays?: number | null;
  run?: number | null;
  startedAt?: string | null;
  finishedAt?: string | null;
  error?: string | null;
};
/** `counts`: how many of its messages have each status. */
export type Campaign = { id: string; version: number; values: CampaignValues; createdBy: string; createdAt: string; updatedAt: string; counts: Record<string, number>; cost: number };
export type ListPerson = { to: string; values: Record<string, string> };
/** What was wrong with a pasted list. */
export type ListAnswer = { read: number; duplicates: number; wrongCount: number; wrong: string[] };
export type CampaignDetail = Campaign & {
  message: ComposeBody;
  /** `columns`: the list's columns and how many people have a value in each; `some`: the first people. */
  people: { total: number; left: number; columns: Record<string, number>; some: ListPerson[] };
  list?: ListAnswer;
  retried?: { queued: number; held: number; refused: number; left: number };
};
type Named = { count: number; some: string[] };
export type CampaignCheck = {
  ready: boolean;
  errors: Record<string, string>;
  warnings: string[];
  people: number;
  reach: number;
  optedOut: Named;
  missing: Named;
  /** The columns the message uses. */
  uses: string[];
  category: string;
  cost: number | null;
  room: number | null;
  days: number;
  needsAdmin: boolean;
  preview: EmailLook | ChatLook;
  sample: ListPerson | null;
};
/** What the form saves; an empty list of people keeps the ones there. */
export type CampaignDraft = { name: string; message: ComposeBody; people: string; addPeople: boolean; sendAt: string; repeatDays: number };
export type CampaignAction = 'start' | 'pause' | 'resume' | 'cancel' | 'retry' | 'copy';

export const campaignsPath = (org: string) => `${orgApi(org)}/campaigns`;
export const campaignPath = (org: string, id: string) => `${campaignsPath(org)}/${encodeURIComponent(id)}`;
export const saveCampaign = (org: string, campaign: CampaignDraft, at?: { id: string; version: number }) =>
  at
    ? request<CampaignDetail>(campaignPath(org, at.id), { method: 'PUT', body: { version: at.version, campaign } })
    : request<CampaignDetail>(campaignsPath(org), { method: 'POST', body: campaign });
export const actOnCampaign = (org: string, id: string, action: CampaignAction) =>
  request<CampaignDetail>(`${campaignPath(org, id)}/do/${action}`, { method: 'POST', body: {} });
export const testCampaign = (org: string, id: string, to: string) =>
  request<{ id: string; status: string; error: string }>(`${campaignPath(org, id)}/test`, { method: 'POST', body: { to } });
export const deleteCampaign = (org: string, id: string, version: number) => request<{ deleted: boolean }>(`${campaignPath(org, id)}?version=${version}`, { method: 'DELETE' });
