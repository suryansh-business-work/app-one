/** A payroll plan for the tests. */
import type { Plan } from './PrepareDialog.tsx';

type Planned = Plan['people'][number];
export const planned = (id: string, name: string, over: Partial<Planned> = {}): Planned => ({ id, name, employeeCode: 'EMP-1', department: 'Tech', status: 'ready', gross: 100, net: 90, issues: [], ...over });
export const plan = (month: string): Plan => ({ month, currency: 'INR', people: [planned('e1', 'Asha Rao')] });
