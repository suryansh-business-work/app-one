/** The org chart's forms: a team structure and one seat in it. */
import { z } from '@dashapp/platform-ui';

export const ORG_LIMITS = { nameMax: 80, titleMax: 120, departmentMax: 80, textMax: 2000, costMax: 100_000_000 } as const;
const L = ORG_LIMITS;

const optionalText = (max: number) => z.string().trim().max(max, `Must be at most ${max} characters`);

export type StructureValues = { name: string; description: string };
export const structureSchema = z
  .object({
    name: z.string().trim().min(1, 'Give the team a name.').max(L.nameMax, `Must be at most ${L.nameMax} characters`),
    description: optionalText(L.textMax),
  })
  .transform((v) => ({ name: v.name, active: true, ...(v.description ? { description: v.description } : {}) }));

export type SeatValues = {
  title: string; kind: string; person: string; department: string; employmentType: string; status: string;
  monthlyCost: string; sortOrder: string; responsibilities: string; notes: string;
};

export const emptySeat = (): SeatValues => ({
  title: '', kind: 'role', person: '', department: '', employmentType: '', status: 'vacant',
  monthlyCost: '', sortOrder: '', responsibilities: '', notes: '',
});

/** A seat's values as the API stores them; empty optional fields are sent as null so an edit can clear them. */
export const seatSchema = z
  .object({
    title: z.string().trim().min(1, 'Give the seat a title.').max(L.titleMax, `Must be at most ${L.titleMax} characters`),
    kind: z.enum(['head', 'department', 'role', 'ai-agent'], 'Choose a kind'),
    person: z.string(),
    department: optionalText(L.departmentMax),
    employmentType: z.string(),
    status: z.enum(['filled', 'vacant', 'optional'], 'Choose a status'),
    monthlyCost: z.string().trim().refine((v) => v === '' || (Number.isFinite(Number(v)) && Number(v) >= 0), 'Enter an amount of 0 or more.')
      .refine((v) => v === '' || Number(v) <= L.costMax, 'That amount is too large'),
    sortOrder: z.string().trim().refine((v) => v === '' || /^-?\d+$/.test(v), 'Enter a whole number'),
    responsibilities: optionalText(L.textMax),
    notes: optionalText(L.textMax),
  })
  .superRefine((v, ctx) => {
    if (v.status === 'filled' && !v.person) ctx.addIssue({ code: 'custom', path: ['person'], message: 'Choose who fills this seat' });
  })
  .transform((v) => ({
    title: v.title,
    kind: v.kind,
    person: v.person || null,
    department: v.department || null,
    employmentType: v.employmentType || null,
    status: v.status,
    monthlyCost: v.monthlyCost === '' ? null : Number(v.monthlyCost),
    sortOrder: v.sortOrder === '' ? null : Number(v.sortOrder),
    responsibilities: v.responsibilities || null,
    notes: v.notes || null,
  }));
