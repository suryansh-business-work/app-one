import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Step from '@mui/material/Step';
import StepLabel from '@mui/material/StepLabel';
import Stepper from '@mui/material/Stepper';
import { useState, type ReactNode } from 'react';
import { t } from '../i18n/texts.ts';
import { errorMessage } from '../api.ts';
import { FormProblem, FormScope } from '../forms/Form.tsx';
import { coversKey } from '../forms/SectionedForm.tsx';
import type { AnyForm } from '../forms/useSchemaForm.ts';

export type WizardStep = {
  label: string;
  /** The step's fields. */
  content: ReactNode;
  /** Checks the step before Next; return false (and show the errors) to stay. */
  validate?: () => boolean;
  /** With `form`: the fields of the step (`contacts` is every row of it), checked before Next. */
  fields?: readonly string[];
  /** A step that may be left empty says so under its label. */
  optional?: boolean;
};

type Props = Readonly<{
  steps: WizardStep[];
  submitLabel: string;
  onCancel?: () => void;
} & ({
  /** The form of `useSchemaForm`, for all the steps. */
  form: AnyForm;
  onSubmit?: undefined;
} | {
  form?: undefined;
  /** Runs after every step passed its check. Throwing shows the message and stays on the last step. */
  onSubmit: () => Promise<void> | void;
})>;

/** A form in steps: a stepper, the current step, Back, Next and a final submit. Each step checks itself before Next. */
export function Wizard({ steps, submitLabel, form, onSubmit, onCancel }: Props) {
  const [active, setActive] = useState(0);
  const [sending, setBusy] = useState(false);
  const [failure, setProblem] = useState<string | null>(null);
  const { busy, problem } = form ?? { busy: sending, problem: failure };
  const last = active === steps.length - 1;
  const step = steps[active];

  const nextOfForm = async ({ trigger, submit }: AnyForm) => {
    if (!last) {
      if (await trigger([...(step?.fields ?? [])], { shouldFocus: true })) setActive(active + 1);
      return;
    }
    const wrong = Object.keys(await submit() ?? {});
    const at = steps.findIndex((s) => wrong.some((key) => s.fields?.some((field) => coversKey(field, key))));
    if (at >= 0) setActive(at);
  };

  const next = async () => {
    if (form) return nextOfForm(form);
    setProblem(null);
    if (step?.validate && !step.validate()) return;
    if (!last) {
      setActive(active + 1);
      return;
    }
    for (const [index, s] of steps.entries()) {
      if (s.validate && !s.validate()) {
        setActive(index);
        return;
      }
    }
    setBusy(true);
    try {
      await onSubmit();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const wizard = (
    <Paper variant="outlined" sx={{ p: { xs: 1.5, md: 2 } }}>
      <Stack spacing={2}>
        <Stepper activeStep={active} alternativeLabel>
          {steps.map((s) => (
            <Step key={s.label}>
              <StepLabel optional={s.optional ? <span>{t('Optional')}</span> : undefined}>{s.label}</StepLabel>
            </Step>
          ))}
        </Stepper>
        <div role="group" aria-label={step?.label}>{step?.content}</div>
        <FormProblem problem={problem} />
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
          {onCancel && <Button color="inherit" onClick={onCancel} disabled={busy}>{t('Cancel')}</Button>}
          <Button color="inherit" onClick={() => setActive(active - 1)} disabled={active === 0 || busy}>{t('Back')}</Button>
          <Button variant="contained" color="inherit" onClick={() => void next()} disabled={busy}>
            {last ? (busy ? t('Saving…') : submitLabel) : t('Next')}
          </Button>
        </Stack>
      </Stack>
    </Paper>
  );
  return form ? <FormScope value={form}>{wizard}</FormScope> : wizard;
}
