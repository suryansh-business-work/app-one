import type { CustomSections } from '@dashapp/platform-ui';
import { Access } from './Access.tsx';
import { Alerts } from './Alerts.tsx';
import { BankChecks } from './BankChecks.tsx';
import { Cancellations } from './Cancellations.tsx';
import { Deductions } from './Deductions.tsx';
import { ExpenseDashboard } from './ExpenseDashboard.tsx';
import { DocSettings } from './DocSettings.tsx';
import { Expenses } from './Expenses.tsx';
import { ExpenseSettings } from './ExpenseSettings.tsx';
import { FailedPayments } from './FailedPayments.tsx';
import { Gateway } from './Gateway.tsx';
import { History } from './History.tsx';
import { Invoices } from './Invoices.tsx';
import { Ledger } from './Ledger.tsx';
import { OrderRefunds } from './OrderRefunds.tsx';
import { Payees } from './Payees.tsx';
import { Payments } from './Payments.tsx';
import { Payouts } from './Payouts.tsx';
import { Payroll } from './Payroll.tsx';
import { ProfitCalculator } from './ProfitCalculator.tsx';
import { Reconcile } from './Reconcile.tsx';
import { Refunds } from './Refunds.tsx';
import { Rentals } from './Rentals.tsx';
import { RoundOffs } from './RoundOffs.tsx';
import { Salaries } from './Salaries.tsx';
import { SendMoney } from './SendMoney.tsx';
import { Startup } from './Startup.tsx';
import { ThisMonth } from './ThisMonth.tsx';
import { Trace } from './Trace.tsx';
import { Withdrawals } from './Withdrawals.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  month: ThisMonth,
  startup: Startup,
  cancellations: Cancellations,
  'expense-dashboard': ExpenseDashboard,
  payments: Payments,
  'failed-payments': FailedPayments,
  refunds: Refunds,
  'order-refunds': OrderRefunds,
  reconcile: Reconcile,
  invoices: Invoices,
  trace: Trace,
  documents: DocSettings,
  history: History,
  'round-offs': RoundOffs,
  payouts: Payouts,
  withdrawals: Withdrawals,
  payees: Payees,
  'bank-checks': BankChecks,
  'send-money': SendMoney,
  payroll: Payroll,
  salaries: Salaries,
  rentals: Rentals,
  ledger: Ledger,
  expenses: Expenses,
  'expense-settings': ExpenseSettings,
  'profit-calculator': ProfitCalculator,
  gateway: Gateway,
  deductions: Deductions,
  alerts: Alerts,
  access: Access,
};
