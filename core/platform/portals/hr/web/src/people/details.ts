/** How someone works and what they show of themselves (`details.rs`): the answer, the calls and the rules of the forms. */
import { rules, y } from '@dashapp/platform-ui';
import { hrPut } from '../api.ts';

export type Details = {
  /** Ids of setup entries; `names` has what they are called. */
  position: string; team: string; grade: string; shift: string;
  names: Record<'position' | 'team' | 'grade' | 'shift', string>;
  workTime: string; workFrom: string; workNote: string; hoursPerDay: number | null; workDays: string[];
  country: string; region: string; city: string;
  bio: string; links: Array<{ label: string; url: string }>;
  /** Which photo it is; null without one. */
  photo: number | null;
  version: number;
};

export const saveDetails = (org: string, id: string, body: object) => hrPut<Details>(org, `employees/${encodeURIComponent(id)}/details`, body);

export const WORK_TIME: Record<string, string> = { full: 'Full time', part: 'Part time' };
export const WORK_FROM: Record<string, string> = { office: 'Office', remote: 'Remote', hybrid: 'Office and remote' };

const HOURS = 'Use 0.25 to 24 hours';
export const workSchema = y.object({
  position: y.string().default(''), team: y.string().default(''), grade: y.string().default(''), shift: y.string().default(''),
  workTime: y.string().default(''), workFrom: y.string().default(''), workNote: rules.text(300),
  hoursPerDay: y.number().nullable().default(null).min(0.25, HOURS).max(24, HOURS),
  workDays: y.array().of(y.string().required()).required(),
  country: y.string().default(''), region: rules.text(80), city: rules.text(80),
});

export const LINKS_MAX = 8;
export const aboutSchema = y.object({
  bio: rules.text(600),
  links: y.array().of(y.object({ label: rules.text(40).required('Name the link.'), url: rules.url().required('Paste the link.') })).max(LINKS_MAX).required(),
  /** A new picture, '' to take the photo away, undefined to leave it. */
  photo: y.string(),
});
