/** The checklist forms' rules, the same as the server's. */
import { rules, y, type InferType } from '@dashapp/platform-ui';

const STEPS_MAX = 60;
const DAYS_MAX = 365;

export const startSchema = y.object({
  employeeId: y.string().required('Choose who it is for.'),
  templateId: y.string().required('Choose a template.'),
});

export const templateSchema = y.object({
  name: rules.text(120).required('Give the checklist a name.'),
  purpose: y.string().oneOf(['joining', 'leaving']).required(),
  auto: y.boolean().required(),
  steps: y.array().of(y.object({
    label: rules.text(200).required('Say what to do.'),
    owner: y.string().oneOf(['hr', 'it', 'manager', 'employee']).required(),
    days: rules.whole(-DAYS_MAX, DAYS_MAX),
  })).min(1, 'Add at least one step.').max(STEPS_MAX).required(),
});
export type TemplateValues = InferType<typeof templateSchema>;
