/** The Finance portal's own API (`/api/o/:org/finance/...`), the module lists its pages read, and the shapes they answer with. */
import { listQuery, moduleApi, orgApi, recordApi, request, withQuery, type PortalRecord, type RecordPage } from '@dashapp/platform-ui';

export const financeApi = (org: string) => `${orgApi(org)}/finance`;
const one = (org: string, path: string, id: string, action: string) => `${financeApi(org)}/${path}/${encodeURIComponent(id)}/${action}`;

/** Up to 100 records of `module` with `filters` (e.g. `{ status: 'pending' }`), newest first unless `sort` says otherwise. */
export const listPath = (org: string, module: string, filters: Record<string, string> = {}, sort = 'createdAt') =>
  withQuery(moduleApi(org, module), listQuery({ filters, sort: { field: sort, dir: 'desc' }, pageSize: 100 }));
export type { RecordPage };

export type Settings = Record<string, unknown>;
export type SettingsAnswer = { settings: Settings; id: string | null };
export const settingsPath = (org: string) => `${financeApi(org)}/settings`;
export const saveSettings = (org: string, body: Settings) => request<SettingsAnswer>(settingsPath(org), { method: 'PUT', body });

export type Point = { label: string; value: number };
export type Metric = { value: number; deltaPct?: number; series?: Point[] };
export type Startup = {
  from: string;
  to: string;
  metrics: Record<string, Metric>;
  settings: { cashInBank: number; fixedExpensesMonthly: number; adSpend: number; manual: Record<string, number> };
};
export const startupPath = (org: string, from: string, to: string) => `${financeApi(org)}/startup?from=${from}&to=${to}`;

export type Option = { kind: string; key: string; label: string; active: boolean; sortOrder: number; id: string | null; builtIn: boolean };
export type Options = Record<string, Option[]>;
export const optionsPath = (org: string) => `${financeApi(org)}/expense-options`;

export type Breakdown = { key: string; total: number; count: number };
export type LedgerDashboard = {
  summary: { count: number; gross: number; refunds: number; net: number; byCategory: Array<{ key: string; total: number }> };
  dashboard: {
    count: number;
    total: number;
    byStatus: Record<string, { count: number; total: number }>;
    totalCompensation: number;
    pendingCompensation: number;
    currentMonth: number;
    previousMonth: number;
    byCategory: Breakdown[];
    byRelatedType: Breakdown[];
    byCompensationMethod: Breakdown[];
  };
};
export const ledgerDashboardPath = (org: string, from: string, to: string) => withQuery(`${financeApi(org)}/ledger/dashboard`, new URLSearchParams(Object.entries({ from, to }).filter(([, v]) => v)).toString());

export type LedgerRefund = { id: string; date: string; amount: number; note: string; at: string };
type Saved = { record: PortalRecord };
export const createLedger = (org: string, body: object) => request<Saved>(`${financeApi(org)}/ledger`, { method: 'POST', body });
export const updateLedger = (org: string, id: string, body: object) => request<Saved>(`${financeApi(org)}/ledger/${encodeURIComponent(id)}`, { method: 'PUT', body });
export const addLedgerRefund = (org: string, id: string, body: object) => request<Saved>(one(org, 'ledger', id, 'refunds'), { method: 'POST', body });
export const removeLedgerRefund = (org: string, id: string, refund: string) =>
  request<Saved>(`${one(org, 'ledger', id, 'refunds')}/${encodeURIComponent(refund)}`, { method: 'DELETE' });

export const reviewExpense = (org: string, id: string, body: object) => request<Saved>(one(org, 'expenses', id, 'review'), { method: 'POST', body });
export const payExpense = (org: string, id: string, body: object) => request<Saved>(one(org, 'expenses', id, 'paid'), { method: 'POST', body });
export const refundPayment = (org: string, id: string, body: object) =>
  request<{ payment: PortalRecord; refund: PortalRecord }>(one(org, 'payments', id, 'refund'), { method: 'POST', body });
export const reviewFailed = (org: string, id: string, body: object) => request<Saved>(one(org, 'failed-payments', id, 'review'), { method: 'POST', body });
export const refundFailed = (org: string, id: string, body: object) => request<Saved>(one(org, 'failed-payments', id, 'refund'), { method: 'POST', body });
export const reviewRelease = (org: string, id: string, body: object) => request<Saved>(one(org, 'payouts', id, 'review'), { method: 'POST', body });
export const payRelease = (org: string, id: string, body: object) => request<Saved>(one(org, 'payouts', id, 'paid'), { method: 'POST', body });
export const decideWithdrawal = (org: string, id: string, body: object) => request<Saved>(one(org, 'withdrawals', id, 'decide'), { method: 'POST', body });
export const settleWithdrawal = (org: string, id: string, body: object) => request<Saved>(one(org, 'withdrawals', id, 'settle'), { method: 'POST', body });
/** The full account number of a withdrawal or transfer (owners and admins; every look is recorded). */
export const accountNumber = async (org: string, module: 'withdrawals' | 'transfers', id: string) =>
  (await request<{ accountNumber: string }>(one(org, module, id, 'account'), { method: 'POST' })).accountNumber;
export const sendMoney = (org: string, body: object) => request<Saved & { repeated: boolean }>(`${financeApi(org)}/transfers`, { method: 'POST', body });
export const settleTransfer = (org: string, id: string, body: object) => request<Saved>(one(org, 'transfers', id, 'settle'), { method: 'POST', body });
export const releasePayroll = (org: string, id: string, body: object) => request<Saved>(one(org, 'payroll', id, 'release'), { method: 'POST', body });
export const returnPayroll = (org: string, id: string, body: object) => request<Saved>(one(org, 'payroll', id, 'return'), { method: 'POST', body });
export const closeRental = (org: string, id: string, body: object) => request<Saved>(one(org, 'rentals', id, 'close'), { method: 'POST', body });

export type Account = { id: string; payee: string | null; payeeEmail: string | null; method: string; holder: string; account: string; ifsc: string };
export const accountsPath = (org: string) => `${financeApi(org)}/accounts`;

export type RoundOffs = { count: number; total: number; rows: Array<{ id: string; day: string; reference: string | null; customer: string | null; total: number; roundOff: number }> };
export const roundOffsPath = (org: string, from: string, to: string) => `${financeApi(org)}/round-offs?from=${from}&to=${to}`;

export type ProfitEntry = {
  label: string;
  unitPrice: number;
  units: number;
  freeUnits: number;
  batches: number;
  taxPct: number;
  platformFeePct: number;
  channelCutPct: number;
  supplierAmount: number;
  supplierCommissionPct: number;
  partnerCommissionPct: number;
  expenses: Array<{ key: string; label: string; amount: number; borneBy: 'business' | 'partner' | 'supplier' }>;
};
export type ProfitResult = {
  totalUnits: number;
  payableUnits: number;
  collectionTotal: number;
  taxAmount: number;
  netAmount: number;
  platformFeeAmount: number;
  channelCutAmount: number;
  supplierReceives: number;
  partnerReceives: number;
  businessRevenue: number;
  expenseTotal: number;
  supplierNet: number;
  partnerNet: number;
  businessNet: number;
  partnerNetPercent: number;
  scaled: { batches: number; collectionTotal: number; businessNet: number; partnerNet: number; supplierNet: number; expenseTotal: number };
};
export type ProfitTotals = { batches: number; collectionTotal: number; businessNet: number; partnerNet: number; supplierNet: number; expenseTotal: number };
export const calculateProfit = (org: string, entries: ProfitEntry[]) =>
  request<{ results: ProfitResult[]; totals: ProfitTotals }>(`${financeApi(org)}/profit/calculate`, { method: 'POST', body: { entries } });
export const saveScenario = (org: string, body: { name: string; entries: ProfitEntry[]; notes: string }) =>
  request<Saved & { totals: ProfitTotals }>(`${financeApi(org)}/profit-scenarios`, { method: 'POST', body });

export const createRecord = (org: string, module: string, values: object) => request<PortalRecord>(moduleApi(org, module), { method: 'POST', body: { values } });
export const updateRecord = (org: string, module: string, record: PortalRecord, values: object) =>
  request<PortalRecord>(recordApi(org, module, record.id), { method: 'PUT', body: { values: { ...record.values, ...values }, version: record.version } });

/** JSON text fields (refunds, withdrawal logs): parsed, or an empty list when absent or broken. */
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
