/** Balance adjustments: the HR desk's rules, checked on the field before sending. */
import { y } from '@dashapp/platform-ui';
import { reasonRule } from '../rules.ts';

const ADJUST_MAX = 365;

/** Days added (positive) or taken away (negative), in half days, with a reason. */
export const adjustmentSchema = y.object({
  employeeId: y.string().required('Choose the employee'),
  leaveType: y.string().required('Choose a leave type'),
  days: y.number().typeError('Enter a number').required('Enter a number').notOneOf([0], 'Adjust by more than zero days')
    .test('most', `Adjust by at most ${ADJUST_MAX} days`, (days) => Math.abs(days) <= ADJUST_MAX)
    .test('half', 'Use steps of half a day', (days) => Number.isInteger(days * 2)),
  note: reasonRule('Say why the balance changes'),
});
