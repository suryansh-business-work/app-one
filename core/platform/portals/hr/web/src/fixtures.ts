/** Test data shared by the HR page tests: sessions, API paths and sample records. */
import { record, sessionAs } from '@dashapp/platform-ui/testing';
import type { PortalDefinition } from '@dashapp/platform-ui';
import portal from '../../portal.json';
import type { Directory, Rec } from './api.ts';
import type { Details } from './people/details.ts';

/** The portal's own definition: the choices its pages read (`useChoices`). */
export const definition = portal as unknown as PortalDefinition;

export const admin = { definition, session: sessionAs('hr', 'admin') };
export const member = { definition, session: sessionAs('hr', 'member', 'ravi@acme.com') };

export const API = '/api/o/acme';
export const HR = `${API}/hr`;
export const M = (module: string) => `${API}/m/${module}`;

export const page = <T>(items: T[]) => ({ items, total: items.length, page: 1, pageSize: 100 });

/** One page of the employee directory with these people on it. */
export const directory = (people: Rec[], more: Partial<Directory> = {}): Directory => {
  const t = (p: Rec, key: string) => (typeof p.values[key] === 'string' ? (p.values[key] as string) : null);
  return {
    items: people.map((p) => ({
      id: p.id, name: t(p, 'name')!, email: t(p, 'email')!, status: t(p, 'status')!, employeeCode: t(p, 'employeeCode'), jobTitle: t(p, 'jobTitle'),
      department: t(p, 'department'), location: t(p, 'location'), employmentType: t(p, 'employmentType'), joinDate: t(p, 'joinDate'), manager: null, team: null, photo: null,
    })),
    total: people.length, page: 1, pageSize: 50, departments: ['Sales', 'Tech'], teams: [], ...more,
  };
};

export const asha = record({
  name: 'Asha Rao', email: 'asha@acme.com', employeeCode: 'EMP-0001', jobTitle: 'Engineer', department: 'Tech', employmentType: 'full-time',
  status: 'active', joinDate: '2025-01-06', noticePeriodDays: 30,
}, { id: 'e1' });
export const ravi = record({
  name: 'Ravi Kumar', email: 'ravi@acme.com', employeeCode: 'EMP-0002', jobTitle: 'Sales lead', department: 'Sales', employmentType: 'full-time',
  status: 'active', joinDate: '2025-03-01', noticePeriodDays: 30,
}, { id: 'e2' });

/** Someone whose work arrangement and photo nobody set. */
export const details: Details = {
  position: '', team: '', grade: '', shift: '', names: { position: '', team: '', grade: '', shift: '' }, workTime: '', workFrom: '', workNote: '', hoursPerDay: null,
  workDays: [], country: '', region: '', city: '', bio: '', links: [], photo: null, version: 0,
};

export const settings = record({
  name: 'default', codePrefix: 'EMP', codeDigits: 4, nextCode: 3, defaultNoticeDays: 30, probationMonths: 6,
  departments: ['Tech', 'Sales'], locations: ['Pune'], weeklyOffDays: ['sat', 'sun'], leaveYearStartMonth: '1', backdateDays: 30,
  payTiming: 'same-month', payDay: 30, draftLeadDays: 5,
  salaryTemplate: JSON.stringify([{ label: 'Basic', kind: 'earning', amount: 0 }, { label: 'HRA', kind: 'earning', amount: 0 }]),
}, { id: 's1', version: 4 });

