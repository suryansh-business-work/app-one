import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { t } from '../i18n/texts.ts';
import { ApiError, errorMessage } from '../api.ts';
import { theme } from '../theme.ts';

export type SubmitResult = void | { fields?: Record<string, string> };

type Props = Readonly<{
  title: string;
  /** One line under the title. */
  description?: ReactNode;
  submitLabel?: string;
  /** The label while saving. */
  busyLabel?: string;
  /** A red (destructive) submit button. */
  danger?: boolean;
  maxWidth?: 'xs' | 'sm' | 'md' | 'lg';
  /**
   * Called on submit. Throw (an `ApiError` with `fields` puts them on `onFieldErrors`) to keep the dialog open with the
   * message; resolve to close it is the caller's job (`onClose` in the caller's success path).
   */
  onSubmit: () => Promise<SubmitResult> | SubmitResult;
  /** Server field errors (422) for the caller to show under its fields. */
  onFieldErrors?: (fields: Record<string, string>) => void;
  onClose: () => void;
  children: ReactNode;
  disabled?: boolean;
}>;

/**
 * A dialog around a form: title, fields, an error line, Cancel and a submit button that shows progress. Escape and the
 * backdrop close it except while saving. Full screen on phones.
 */
export function FormDialog({ title, description, submitLabel = t('Save'), busyLabel = t('Saving…'), danger, maxWidth = 'sm', onSubmit, onFieldErrors, onClose, children, disabled }: Props) {
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'), { noSsr: true });
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setProblem(null);
    setBusy(true);
    try {
      const result = await onSubmit();
      if (result && result.fields && Object.keys(result.fields).length) onFieldErrors?.(result.fields);
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length) onFieldErrors?.(error.fields);
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth={maxWidth} fullScreen={fullScreen} aria-labelledby={`${id}-title`}>
      <form onSubmit={(event) => void submit(event)} noValidate>
        <DialogTitle id={`${id}-title`}>{title}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            {description && <Typography variant="body2" color="text.secondary">{description}</Typography>}
            {children}
            {problem && <Alert severity="error">{problem}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={onClose} disabled={busy}>{t('Cancel')}</Button>
          <Button type="submit" variant="contained" color={danger ? 'error' : 'inherit'} disabled={busy || disabled}>{busy ? busyLabel : submitLabel}</Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
