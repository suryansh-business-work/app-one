/** Sample sessions, the portal's own definition and list answers for the page tests. */
import { sessionAs, type ApiCall } from '@dashapp/platform-ui/testing';
import type { PortalDefinition, PortalRecord } from '@dashapp/platform-ui';
import portal from '../../portal.json';

export const definition = portal as PortalDefinition;
export const admin = sessionAs('finance', 'admin', 'priya@acme.com');
export const member = sessionAs('finance', 'member', 'dev@acme.com');
export const FIN = '/api/o/acme/finance';
export const M = (module: string) => `/api/o/acme/m/${module}`;

/** A module list that answers by the `f.status` filter (the queues), and everything for the log (no filter). */
export function byStatus(lists: Record<string, PortalRecord[]>) {
  return (call: ApiCall) => {
    const status = call.query.get('f.status');
    const items = status === null ? Object.values(lists).flat() : (lists[status] ?? []);
    return { items, total: items.length, page: 1, pageSize: 100 };
  };
}

export const defaults = {
  gstRegistered: false, gstin: null, gstPct: 18, platformFeePct: 5, partnerCommissionPct: 10, supplierCommissionPct: 10,
  productCommissionPct: 5, channelCutPct: 3, cancellationDeductionPct: 0, minWithdrawalPartner: 1000, minWithdrawalSupplier: 1000,
  minWithdrawalAffiliate: 1000, minWithdrawalContractor: 1000, partnerPayoutMode: 'immediate', supplierPayoutMode: 'immediate',
  payoutDay: 'mon', payoutTime: '18:00', rentalsEnabled: true, rentalCommissionPct: 10, rentalCutoffHours: 2, rentalAutoReleaseDays: 3,
  rentRefundableOnCancel: true, depositRefundable: true, rentalTerms: null, cashInBank: 0, fixedExpensesMonthly: 0, adSpend: 0, manualMetrics: null,
};
export const settingsAnswer = (over: Record<string, unknown> = {}) => ({ settings: { ...defaults, ...over }, id: null });
