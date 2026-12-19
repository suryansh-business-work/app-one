/** Onboarding and exit checklists: what the HR extension answers and the calls of the page. */
import { hrDelete, hrPost, hrPut } from '../api.ts';
import type { TemplateValues } from './schemas.ts';

export type Step = {
  key: string; label: string; owner: string; days: number; due: string; done: boolean; by: string | null; at: string | null; note: string | null;
};
export type Checklist = {
  id: string; title: string; purpose: string; employeeId: string; employee: string; employeeName: string; baseDate: string; status: 'open' | 'done';
  steps: Step[]; createdAt: string; done: number; total: number; late: number;
};
export type Template = { id: string; name: string; purpose: string; auto: boolean; steps: Array<{ label: string; owner: string; days: number }> };
export type Lists = { checklists: Checklist[]; templates: Template[] };
/** One checklist, with the equipment its person still has. */
export type OneList = Checklist & { held: Array<{ id: string; title: string; issuedOn: string | null }> };

const at = (id: string) => `checklists/${encodeURIComponent(id)}`;
export const listPath = at;
export const startList = (org: string, body: { employeeId: string; templateId: string }) => hrPost<Checklist>(org, 'checklists', body);
export const tickStep = (org: string, id: string, key: string, done: boolean) => hrPut<OneList>(org, `${at(id)}/steps/${encodeURIComponent(key)}`, { done });
export const removeList = (org: string, id: string) => hrDelete(org, at(id));
export const saveTemplate = (org: string, id: string | null, body: TemplateValues) =>
  id ? hrPut<Template>(org, `checklist-templates/${encodeURIComponent(id)}`, body) : hrPost<Template>(org, 'checklist-templates', body);
export const removeTemplate = (org: string, id: string) => hrDelete(org, `checklist-templates/${encodeURIComponent(id)}`);

export const PURPOSE: Record<string, string> = { joining: 'Joining', leaving: 'Leaving' };
export const OWNER: Record<string, string> = { hr: 'HR', it: 'IT', manager: 'Their manager', employee: 'The employee' };

const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** When a step of a template is due: "3 days before the last day". */
export function whenText(purpose: string, n: number): string {
  const base = purpose === 'leaving' ? 'the last day' : 'the joining day';
  if (n === 0) return `On ${base}`;
  return n > 0 ? `${days(n)} after ${base}` : `${days(-n)} before ${base}`;
}
