/** Sample answers of the Employee API for the page tests. */
import { record, sessionAs } from '@dashapp/platform-ui/testing';
import type { PortalRecord } from '@dashapp/platform-ui';
import type { Me } from './api.ts';
import type { PortalDefinition } from '@dashapp/platform-ui';
import portal from '../../portal.json';

/** The portal's own definition: the choices its pages read (`useChoices`). */
export const definition = portal as unknown as PortalDefinition;

export const member = sessionAs('employee', 'member', 'asha@acme.com');
export const ME = '/api/o/acme/me';

export const profile: PortalRecord = record({
  name: 'Asha Rao', email: 'asha@acme.com', employeeCode: 'EMP-0042', jobTitle: 'Designer', department: 'Product',
  managerEmail: 'meera@acme.com', employmentType: 'full-time', status: 'active', joinDate: '2024-04-01', noticePeriodDays: 30,
  phone: '+91 98765 43210', personalEmail: 'asha@home.in', address: '12 MG Road', emergencyContact: 'Ravi 98765 00000',
  bankAccountName: 'Asha Rao', bankAccountMasked: '••••9012', ifsc: 'HDFC0001234', bankName: 'HDFC Bank', panMasked: '•••• 234F',
}, { id: 'p1' });

export function meAnswer(over: Partial<Me> = {}): Me {
  return {
    profile,
    managerName: 'Meera Iyer',
    balances: {
      year: 2026, from: '2026-01-01', to: '2026-12-31', balances: [
        { code: 'casual', name: 'Casual', paid: true, granted: 12, carried: 1, adjusted: 0, taken: 4, pending: 1, available: 8, closing: 9 },
        { code: 'unpaid', name: 'Unpaid', paid: false, granted: 0, carried: 0, adjusted: 0, taken: 0, pending: 0, available: null, closing: 0 },
      ],
    },
    rules: { weeklyOffs: [0, 6], leaveYearStartMonth: 1, backdateDays: 30 },
    leaveTypes: [
      record({ name: 'Casual', code: 'casual', paid: true, allowHalfDay: true, active: true }, { id: 't1' }),
      record({ name: 'Unpaid', code: 'unpaid', paid: false, allowHalfDay: false, active: true }, { id: 't2' }),
    ],
    work: { photo: null, links: [] },
    reports: 0,
    ...over,
  };
}
