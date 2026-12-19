/** Setup lists for the tests. */
import type { Entry, Kind, Setup } from './lists.ts';

export const entry = (id: string, name: string, values: Record<string, unknown> = {}, over: Partial<Entry> = {}): Entry => ({ id, name, values, active: true, version: 1, people: 0, ...over });

export const setup = (over: Partial<Record<Kind, Entry[]>> = {}): Setup => ({
  lists: {
    department: [entry('d1', 'Tech', { code: 'T', head: 'e1' }, { people: 3 }), entry('d2', 'Old desk', {}, { active: false })],
    position: [entry('p1', 'Senior engineer', { department: 'd1', grade: 'g1', employmentType: 'full-time', headcount: 4, minPay: 1000, maxPay: 2500.5 })],
    team: [entry('t1', 'Core', { department: 'd1', lead: 'e1' }, { people: 2 })],
    grade: [entry('g1', 'G1', { level: 1 })],
    shift: [entry('s1', 'Day', { starts: '09:30', ends: '18:00', breakMinutes: 60 })],
    location: [entry('l1', 'Pune', { city: 'Pune', country: 'in', timeZone: 'Asia/Kolkata' })],
    'employment-type': [entry('full-time', 'Full-time', { payrollEligible: true }, { people: 2 }), entry('intern', 'Intern', { payrollEligible: false })],
    'leave-terms': [entry('lt1', 'IN casual', { country: 'in', leaveType: 'casual', offered: true, annualQuota: 12, carryForwardMax: 0 })],
    ...over,
  },
  countries: [{ value: 'in', label: 'India' }, { value: 'us', label: 'United States' }],
  leaveTypes: [{ value: 'casual', label: 'Casual leave' }, { value: 'sick', label: 'Sick leave' }],
});
