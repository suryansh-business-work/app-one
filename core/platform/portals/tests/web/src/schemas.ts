/** What the forms check before they send: the server's own limits. */
import { recordSchema, rules, y, type Field, type FileValue } from '@dashapp/platform-ui';
import type { SignalId } from './api.ts';

const { day, text, whole } = rules;
const long = () => text(10_000);

export const bugSchema = y.object({ title: text(180), severity: text(), assignee: text(), description: long() });

export const runSchema = y.object({ name: text().required('Give the run a name.'), environment: text(), build: text(), dueDate: day(), notes: long() });

/** A new run: every case of its project, those of a plan, or chosen ones. */
export const newRunSchema = runSchema.shape({
  project: text().required('Choose a project.'),
  assignee: text(),
  what: text(),
  plan: text().when('what', { is: 'plan', then: (plan) => plan.required('Choose a plan.') }),
  cases: y.array(y.object({ id: text() })).default([]).when('what', { is: 'cases', then: (cases) => cases.min(1, 'Choose at least one case.') }),
});

export const assignSchema = y.object({ assignee: text() });
export const commentSchema = y.object({ body: text(2000).required('Write the comment first.') });

const NAME = 'Say what it is for, in at most 80 characters.';
export const tokenSchema = y.object({ name: y.string().trim().max(80, NAME).required(NAME), expiresInDays: y.number().nullable().default(null) });

/** A test case; its steps are rows here, and one text in the module. */
export const caseSchema = (fields: readonly Field[]) => recordSchema(fields).shape({
  steps: y.array(y.object({
    action: text().when('expected', { is: Boolean, then: (action) => action.required('Say what to do.') }),
    expected: text(),
  })).max(100).default([]),
});

const BAD = ['failed', 'blocked'];
type Marks = ReadonlyArray<{ status: string; note?: string }>;

/** The result the steps add up to, as the server works it out. */
export function resultOf(marks: Marks): string {
  const has = (status: string) => marks.some((m) => m.status === status);
  if (has('failed')) return 'failed';
  if (has('blocked')) return 'blocked';
  if (!marks.some((m) => m.status)) return 'untested';
  if (has('')) return 'in-progress';
  return has('passed') ? 'passed' : 'skipped';
}

/** What happened when a case was run; without a `status` the steps decide. */
export const executeSchema = y.object({
  marks: y.array(y.object({ status: text(), note: text(300) })).default([]),
  status: text().test('steps', 'A step failed or is blocked, so the case did not pass.', (status, { parent }) => status !== 'passed' || !(parent.marks as Marks).some((m) => BAD.includes(m.status))),
  note: long().test('said', 'Say what went wrong, here or on the step.', (note, { parent }) => {
    const marks = parent.marks as Marks;
    return Boolean(note) || !BAD.includes(parent.status || resultOf(marks)) || marks.some((m) => BAD.includes(m.status) && m.note);
  }),
  evidence: y.array(y.mixed<FileValue>().defined()).default([]),
});

const flag = y.boolean().default(false);
const weight = () => whole(0, 100, 'Use weights from 0 to 100.');
const SCORE = 'High must be above medium, and both between 1 and 100.';
const DAYS = 'Keep runs for 7 to 3650 days, or 0 for ever.';
const weights: Record<SignalId, ReturnType<typeof weight>> = { automated: weight(), coverage: weight(), manual: weight(), bugs: weight(), stability: weight(), regression: weight() };

/** `stages` are the columns of the board, each with a limit of its own. */
export const settingsSchema = (stages: readonly string[]) => y.object({
  weights: y.object(weights).test('sum', 'Give at least one signal a weight.', (all) => Object.values(all).some((n) => n !== 0)),
  high: whole(1, 100, SCORE).test('above', SCORE, (high, { parent }) => !(parent.medium >= high)),
  medium: whole(1, 100, SCORE),
  minCoverage: whole(0, 100, 'Use a percentage from 0 to 100.'),
  errorBugs: whole(0, 1_000_000, 'Use a number up to 1,000,000, or 0.'),
  keepDays: whole(0, 3650, DAYS).test('week', DAYS, (days) => days === 0 || days >= 7),
  autoBugs: flag,
  codeGate: flag,
  columnLimits: y.object(Object.fromEntries(stages.map((stage) => [stage, whole(0, 1000, 'A column holds 1 to 1000 cards, or 0 for no limit.')]))),
});
