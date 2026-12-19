import type { CustomSections } from '@dashapp/platform-ui';
import { Analytics } from './analytics/Analytics.tsx';
import { AttendanceMonth } from './attendance/AttendanceMonth.tsx';
import { BankRequests } from './bank/BankRequests.tsx';
import { Checklists } from './checklists/Checklists.tsx';
import { Desk } from './desk/Desk.tsx';
import { Exits } from './exits/Exits.tsx';
import { Balances } from './leave/Balances.tsx';
import { LeaveRequests } from './leave/LeaveRequests.tsx';
import { Notify } from './notify/Notify.tsx';
import { OrgChart } from './org/OrgChart.tsx';
import { Payroll } from './payroll/Payroll.tsx';
import { People } from './people/People.tsx';
import { Company, CountryLeave } from './setup/Company.tsx';
import { Settings } from './settings/Settings.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  desk: Desk,
  analytics: Analytics,
  people: People,
  company: Company,
  'org-chart': OrgChart,
  checklists: Checklists,
  exits: Exits,
  notify: Notify,
  'attendance-month': AttendanceMonth,
  leave: LeaveRequests,
  'leave-balances': Balances,
  'country-leave': CountryLeave,
  payroll: Payroll,
  'bank-requests': BankRequests,
  settings: Settings,
};
