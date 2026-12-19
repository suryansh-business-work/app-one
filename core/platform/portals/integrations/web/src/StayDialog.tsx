/** The dialogs with a form that stay open to show what came of it: a test, an upload, a request. */
import { FormProblem, FormScope, type AnyForm } from '@dashapp/platform-ui';
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Link, Stack, useMediaQuery, type Theme } from '@mui/material';
import { useId, type ReactNode } from 'react';

type Props = Readonly<{
  form: AnyForm;
  title: ReactNode;
  submitLabel: string;
  busyLabel: string;
  /** The button that leaves. */
  closeLabel?: string;
  /** Nothing is left to send. */
  done?: boolean;
  /** Something else than the form is at work. */
  busy?: boolean;
  /** Other buttons, before the one that sends. */
  actions?: ReactNode;
  maxWidth?: 'xs' | 'sm';
  onClose: () => void;
  children: ReactNode;
}>;

export function StayDialog({ form, title, submitLabel, busyLabel, closeLabel = 'Close', done, busy, actions, maxWidth = 'xs', onClose, children }: Props) {
  const id = useId();
  const phone = useMediaQuery((theme: Theme) => theme.breakpoints.down('sm'));
  const waiting = form.busy || Boolean(busy);
  const paper = { component: 'form', noValidate: true, onSubmit: form.submit };
  return (
    <FormScope value={form}>
      <Dialog open onClose={waiting ? undefined : onClose} fullWidth maxWidth={maxWidth} fullScreen={phone} aria-labelledby={id} slotProps={{ paper: paper as object }}>
        <DialogTitle id={id} component={typeof title === 'string' ? 'h2' : 'div'}>{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            {children}
            <FormProblem problem={form.problem} />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={onClose} disabled={waiting}>{closeLabel}</Button>
          {actions}
          {!done && <Button type="submit" variant="contained" disabled={waiting}>{form.busy ? busyLabel : submitLabel}</Button>}
        </DialogActions>
      </Dialog>
    </FormScope>
  );
}

/** What the provider said, with where to see it. */
export function Said({ ok, message, href, link }: Readonly<{ ok: boolean; message: string; href?: string | null; link?: string }>) {
  return (
    <Alert severity={ok ? 'success' : 'error'} sx={{ overflowWrap: 'anywhere' }}>
      {message} {href && <Link href={href} target="_blank" rel="noopener noreferrer">{link ?? href}</Link>}
    </Alert>
  );
}
