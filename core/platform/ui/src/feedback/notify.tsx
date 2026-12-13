import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Snackbar from '@mui/material/Snackbar';
import { useEffect, useState } from 'react';

export type NotifySeverity = 'info' | 'success' | 'warning' | 'error';

export type NotifyOptions = {
  severity?: NotifySeverity;
  /** Milliseconds before it hides itself; errors stay 8 s by default, the rest 4 s. */
  duration?: number;
  /** A button in the toast ("Undo", "Open"). */
  action?: { label: string; onClick: () => void };
};

type Toast = { id: number; message: string; severity: NotifySeverity; duration: number; action?: NotifyOptions['action'] };

const EVENT = 'dashapp:notify';
let nextId = 0;

/**
 * Shows a toast from anywhere (a page, a hook, a callback). The `ToastHost` that `PortalApp` mounts shows them one
 * after another, so two quick saves never hide each other's message.
 */
export function notify(message: string, options: NotifyOptions | NotifySeverity = {}): void {
  if (!message) return;
  const { severity = 'info', duration, action } = typeof options === 'string' ? { severity: options } as NotifyOptions : options;
  nextId += 1;
  const toast: Toast = { id: nextId, message, severity, duration: duration ?? (severity === 'error' ? 8000 : 4000), action };
  window.dispatchEvent(new CustomEvent<Toast>(EVENT, { detail: toast }));
}

export const notifySuccess = (message: string, options: Omit<NotifyOptions, 'severity'> = {}) => notify(message, { ...options, severity: 'success' });
export const notifyError = (message: string, options: Omit<NotifyOptions, 'severity'> = {}) => notify(message, { ...options, severity: 'error' });
export const notifyWarning = (message: string, options: Omit<NotifyOptions, 'severity'> = {}) => notify(message, { ...options, severity: 'warning' });

const API = Object.freeze({ notify, notifySuccess, notifyError, notifyWarning });

/** The same functions as a hook, for code that prefers hooks (stable identity). */
export function useNotify() {
  return API;
}

/** Renders the toasts `notify` sends. Mount once near the root (PortalApp and renderPage already do). */
export function ToastHost() {
  const [queue, setQueue] = useState<Toast[]>([]);
  const [open, setOpen] = useState(true);
  const current = queue[0];

  useEffect(() => {
    const onToast = (event: Event) => setQueue((items) => [...items, (event as CustomEvent<Toast>).detail]);
    window.addEventListener(EVENT, onToast);
    return () => window.removeEventListener(EVENT, onToast);
  }, []);

  useEffect(() => setOpen(true), [current?.id]);

  if (!current) return null;
  const close = () => setOpen(false);
  return (
    <Snackbar
      key={current.id}
      open={open}
      autoHideDuration={current.duration}
      onClose={(_, reason) => { if (reason !== 'clickaway') close(); }}
      slotProps={{ transition: { onExited: () => setQueue((items) => items.slice(1)) } }}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
    >
      <Alert
        severity={current.severity}
        variant="filled"
        onClose={close}
        role={current.severity === 'error' ? 'alert' : 'status'}
        action={current.action && (
          <Button color="inherit" size="small" onClick={() => { current.action!.onClick(); close(); }}>{current.action.label}</Button>
        )}
        sx={{ width: '100%', alignItems: 'center' }}
      >
        {current.message}
      </Alert>
    </Snackbar>
  );
}
