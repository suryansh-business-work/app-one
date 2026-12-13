/** Words for the values HR records keep (the options of portal.json, with the tone their chips take). */
import type { Tone } from '@dashapp/platform-ui';

type Labels = Record<string, string>;
export const label = (labels: Labels, value: unknown): string => (typeof value === 'string' && labels[value]) || (typeof value === 'string' ? value : '');

export const EMPLOYMENT: Labels = { 'full-time': 'Full time', 'part-time': 'Part time', contract: 'Contract', intern: 'Intern', consultant: 'Consultant' };
export const STATUS: Labels = { onboarding: 'Onboarding', active: 'Active', 'on-notice': 'On notice', exited: 'Exited' };
export const STATUS_TONE: Record<string, Tone> = { onboarding: 'info', active: 'good', 'on-notice': 'warn', exited: 'neutral' };
export const EXIT_TYPE: Labels = { resignation: 'Resignation', termination: 'Termination', 'end-of-contract': 'End of contract', retirement: 'Retirement', other: 'Other' };
export const PAY_REASON: Labels = { hire: 'Hire', revision: 'Revision', promotion: 'Promotion', correction: 'Correction' };
export const LINE_KIND: Labels = { earning: 'Earning', deduction: 'Deduction', employer: 'Employer contribution' };
export const JOB_REASON: Labels = { promotion: 'Promotion', transfer: 'Transfer', 'role-change': 'Role change', 'manager-change': 'Manager change', correction: 'Correction' };

export const HISTORY: Labels = {
  hired: 'Hired',
  'personal-updated': 'Personal details updated',
  'contact-updated': 'Contact details updated by the employee',
  'job-changed': 'Job changed',
  'compensation-added': 'Pay revision added',
  'compensation-removed': 'Upcoming pay revision withdrawn',
  'bank-updated': 'Bank details updated',
  'exit-scheduled': 'Exit recorded — serving notice',
  'exit-cancelled': 'Exit cancelled',
  exited: 'Exited',
  rehired: 'Rehired',
};

export const LEAVE_TYPE: Labels = { casual: 'Casual', sick: 'Sick', earned: 'Earned', 'comp-off': 'Comp off', unpaid: 'Unpaid', other: 'Other' };
export const LEAVE_STATUS: Labels = { pending: 'Waiting', approved: 'Approved', rejected: 'Declined', cancelled: 'Cancelled' };
export const LEAVE_TONE: Record<string, Tone> = { pending: 'warn', approved: 'good', rejected: 'bad', cancelled: 'neutral' };
export const HALF_DAY: Labels = { 'first-half': 'First half', 'second-half': 'Second half' };

export const RUN_STATUS: Labels = { draft: 'Draft', approved: 'Approved by HR', released: 'Released' };
export const RUN_TONE: Record<string, Tone> = { draft: 'warn', approved: 'info', released: 'good' };
export const ISSUE: Labels = {
  'no-compensation': 'No pay revision',
  'no-bank': 'No bank account',
  'negative-net': 'Deductions exceed earnings',
  'unsupported-currency': 'Not paid in rupees',
  'pending-leave': 'Leave waiting for a decision',
  'target-not-reviewed': 'Target not reviewed yet',
};
/** Issues that stop a run from being approved until the salary is fixed or held. */
export const BLOCKING = new Set(['no-compensation', 'no-bank', 'negative-net', 'unsupported-currency']);
export const RUN_EVENT: Labels = {
  drafted: 'Prepared',
  recomputed: 'Worked out again',
  adjusted: 'Salary adjusted',
  held: 'Salary held',
  'released-hold': 'Hold removed',
  approved: 'Approved by HR',
  returned: 'Sent back to draft',
  released: 'Released',
};

export const BANK_STATUS: Labels = { pending: 'Waiting for HR', approved: 'Approved', rejected: 'Declined' };
export const BANK_TONE: Record<string, Tone> = { pending: 'warn', approved: 'good', rejected: 'bad' };

export const SEAT_KIND: Labels = { head: 'Head', department: 'Department', role: 'Role', 'ai-agent': 'AI agent' };
export const SEAT_STATUS: Labels = { filled: 'Filled', vacant: 'Open', optional: 'Optional' };

export const WEEKDAYS: Array<[string, string]> = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday']];
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const PAY_TIMING: Labels = { 'same-month': 'In the same month', 'next-month': 'In the next month' };

export const options = (labels: Labels): Array<[string, string]> => Object.entries(labels);
