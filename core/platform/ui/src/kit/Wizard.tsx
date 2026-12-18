import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Step from '@mui/material/Step';
import StepLabel from '@mui/material/StepLabel';
import Stepper from '@mui/material/Stepper';
import { useState, type ReactNode } from 'react';
import { t } from '../i18n/texts.ts';
import { errorMessage } from '../api.ts';

export type WizardStep = {
  label: string;
  /** The step's fields. */
  content: ReactNode;
  /** Checks the step before Next; return false (and show the errors) to stay. */
  validate?: () => boolean;
  /** A step that may be left empty says so under its label. */
  optional?: boolean;
};

type Props = Readonly<{
  steps: WizardStep[];
  submitLabel: string;
  /** Runs after every step passed its check. Throwing shows the message and stays on the last step. */
  onSubmit: () => Promise<void> | void;
  onCancel?: () => void;
}>;

/** A form in steps: a stepper, the current step, Back, Next and a final submit. Each step checks itself before Next. */
export function Wizard({ steps, submitLabel, onSubmit, onCancel }: Props) {
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const last = active === steps.length - 1;
  const step = steps[active];

  const next = async () => {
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

  return (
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
        {problem && <Alert severity="error">{problem}</Alert>}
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
}
