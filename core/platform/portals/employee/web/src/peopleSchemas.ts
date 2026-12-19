/** The rules of the forms about goals, reviews, trainings, attendance, requests and a manager's answers: the server's, checked here first. */
import { rules, y } from '@dashapp/platform-ui';

const NOTE_MAX = 2000;
const REVIEW_MAX = 8000;
const assessment = () => rules.text(REVIEW_MAX).required('Write your assessment.').min(10, 'Write at least 10 characters.');
/** Up to one decimal, from 0 to `max`; empty passes. */
const share = (max: number) => y.number().typeError('Enter a number.').min(0).max(max);

export const goalSchema = y.object({
  done: y.boolean().required(),
  progress: share(100).when('done', ([done], s) => (done ? s : s.required('Say how far you are.'))),
  note: rules.text(NOTE_MAX),
});

export const selfSchema = y.object({ assessment: assessment() });

export const trainingSchema = y.object({
  status: y.string().oneOf(['in-progress', 'completed']).required('Say if you started or finished it.'),
  certificate: rules.url(),
  note: rules.text(NOTE_MAX),
});

export const attendanceSchema = y.object({ status: y.string().required('Choose how you work today.'), note: rules.text(500) });

export const requestSchema = y.object({
  title: rules.text(200).required('Say what you need.'),
  type: y.string().required('Choose a type.'),
  priority: y.string().oneOf(['low', 'medium', 'high']).required(),
  neededBy: rules.day(),
  details: rules.text(5000),
});

export const answerSchema = y.object({
  decision: y.string().oneOf(['approved', 'declined'] as const).required(),
  note: rules.text(500).when('decision', ([decision], s) => (decision === 'declined' ? s.required('Say why you decline it').min(3, 'Say why you decline it') : s)),
});

export const goalNoteSchema = y.object({ note: rules.text(NOTE_MAX).required('Write a note.') });

export const managerSchema = y.object({
  rating: y.string().required('Choose a rating.'),
  score: share(10).nullable().default(null),
  assessment: assessment(),
  actionPlan: rules.text(REVIEW_MAX),
});

export const handOverSchema = (today: string) => y.object({
  toEmail: y.string().required('Choose who answers for you.'),
  startDate: rules.day().required('Choose the first day.').test('ahead', 'Choose today or a later day.', (d) => !d || d >= today),
  endDate: rules.day().required('Choose the last day.').when('startDate', ([start], s) => s.test('order', 'The last day cannot be before the first day.', (d) => !d || !start || d >= start)),
  note: rules.text(500),
});
