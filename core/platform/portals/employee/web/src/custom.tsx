import type { CustomSections } from '@dashapp/platform-ui';
import { Bank } from './Bank.tsx';
import { Expenses } from './Expenses.tsx';
import { Leave } from './Leave.tsx';
import { MyRecord } from './MyRecord.tsx';
import { Payslips } from './Payslips.tsx';
import { Targets } from './Targets.tsx';
import { TeamCalendar } from './TeamCalendar.tsx';

/** Pages for the `custom` sections in portal.json. */
export const custom: CustomSections = {
  'my-record': MyRecord,
  leave: Leave,
  calendar: TeamCalendar,
  targets: Targets,
  payslips: Payslips,
  bank: Bank,
  expenses: Expenses,
};
