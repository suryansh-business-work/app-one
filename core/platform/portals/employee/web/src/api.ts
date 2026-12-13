/** The Employee portal's own API (`/api/o/:org/me/...`) and the shapes it answers with. */
import { orgApi, request, type PortalRecord } from '@dashapp/platform-ui';

/** One leave type's figures for a leave year, as HR worked them out. `available` is null for unpaid types. */
export type Balance = {
  code: string;
  name: string;
  paid: boolean;
  granted: number;
  carried: number;
  adjusted: number;
  taken: number;
  pending: number;
  available: number | null;
  closing: number;
};
export type LeaveBalances = { year: number; from: string; to: string; balances: Balance[] };
export type WorkRules = { weeklyOffs: number[]; leaveYearStartMonth: number; backdateDays: number };

export type Me = {
  profile: PortalRecord | null;
  balances: LeaveBalances | null;
  rules: WorkRules;
  leaveTypes: PortalRecord[];
  reports: number;
};

export type Preview = { days: number; dates: Array<[string, number]>; holidays: Array<{ date: string; name: string }> };
export type Team = { members: Array<{ name: string | null; email: string | null; jobTitle: string | null }>; leave: PortalRecord[] };
export type CalendarLeave = {
  id: string;
  from: string;
  to: string;
  name: string;
  email: string;
  status: string;
  leaveType: string | null;
  halfDay: string | null;
  mine: boolean;
};
export type MonthView = {
  month: string;
  weeklyOffs: number[];
  holidays: Array<{ date: string; name: string; optional: boolean }>;
  leave: CalendarLeave[];
};

export type LeaveInput = { summary: string; leaveType: string; startDate: string; endDate: string; halfDay: string | null; handover: string };
export type ContactInput = { phone: string; personalEmail: string; address: string; emergencyContact: string };
export type TargetReport = { selfPercent: number; achievedValue: number | null; selfComment: string };
export type BankInput = {
  accountName: string;
  accountNumber: string;
  ifsc: string;
  bankName: string;
  reason: string;
  proof: { id: string; name: string; mime: string; size: number };
};

export const mePath = (org: string) => `${orgApi(org)}/me`;
export const teamPath = (org: string) => `${mePath(org)}/team`;
export const calendarPath = (org: string, month: string) => `${mePath(org)}/calendar?month=${encodeURIComponent(month)}`;

export const previewLeave = (org: string, body: Omit<LeaveInput, 'summary' | 'handover'>) =>
  request<Preview>(`${mePath(org)}/leave/preview`, { method: 'POST', body });
export const applyLeave = (org: string, body: LeaveInput) =>
  request<{ request: PortalRecord }>(`${mePath(org)}/leave`, { method: 'POST', body });
export const cancelLeave = (org: string, id: string) =>
  request<{ request: PortalRecord }>(`${mePath(org)}/leave/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
export const saveContact = (org: string, body: ContactInput) =>
  request<{ profile: PortalRecord }>(`${mePath(org)}/contact`, { method: 'PUT', body });
export const submitTarget = (org: string, id: string, body: TargetReport) =>
  request<{ target: PortalRecord }>(`${mePath(org)}/targets/${encodeURIComponent(id)}/submit`, { method: 'POST', body });
export const requestBankChange = (org: string, body: BankInput) =>
  request<{ change: PortalRecord }>(`${mePath(org)}/bank-changes`, { method: 'POST', body });

/** HR's JSON text fields (payslip breakdown, adjustments): parsed, or an empty list when absent or broken. */
export function jsonList<T>(raw: unknown): T[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

export const str = (v: unknown): string => (typeof v === 'string' ? v : '');
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The signed-in person's own records of an owned module (any role), in the module's order. */
export const minePath = (org: string, module: string) => `${mePath(org)}/records/${encodeURIComponent(module)}`;
export type Mine = { items: PortalRecord[] };
