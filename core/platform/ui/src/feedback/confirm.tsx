import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Typography from '@mui/material/Typography';
import { createContext, useCallback, useContext, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n/texts.ts';

export type ConfirmOptions = {
  title: string;
  /** What will happen, in a sentence or two. */
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** A red confirm button, for deletes and other things that cannot be undone. */
  destructive?: boolean;
};

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Confirm | null>(null);

/**
 * Mounts one confirm dialog for the tree below. `PortalApp` (and `renderPage` in tests) already mount it, so pages
 * only call `useConfirm()`.
 */
export function ConfirmProvider({ children }: Readonly<{ children: ReactNode }>) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((value: boolean) => void) | null>(null);
  const id = useId();

  const settle = useCallback((value: boolean) => {
    const resolve = resolver.current;
    resolver.current = null;
    setOptions(null);
    resolve?.(value);
  }, []);

  const confirm = useCallback<Confirm>((next) => new Promise<boolean>((resolve) => {
    // A second ask while one is open answers the first with "no": only one question is on screen at a time.
    resolver.current?.(false);
    resolver.current = resolve;
    setOptions(next);
  }), []);

  const value = useMemo(() => confirm, [confirm]);

  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <Dialog open={options !== null} onClose={() => settle(false)} maxWidth="xs" fullWidth aria-labelledby={`${id}-title`} aria-describedby={options?.message ? `${id}-message` : undefined}>
        <DialogTitle id={`${id}-title`}>{options?.title}</DialogTitle>
        {options?.message && (
          <DialogContent>
            {typeof options.message === 'string'
              ? <Typography id={`${id}-message`} variant="body2" color="text.secondary">{options.message}</Typography>
              : <div id={`${id}-message`}>{options.message}</div>}
          </DialogContent>
        )}
        <DialogActions>
          <Button color="inherit" onClick={() => settle(false)}>{options?.cancelLabel ?? t('Cancel')}</Button>
          <Button variant="contained" color={options?.destructive ? 'error' : 'inherit'} onClick={() => settle(true)} autoFocus>
            {options?.confirmLabel ?? (options?.destructive ? t('Delete') : t('Confirm'))}
          </Button>
        </DialogActions>
      </Dialog>
    </ConfirmContext.Provider>
  );
}

/**
 * `useConfirm` for shared blocks that may render outside a provider (a test, a page of another app): falls back to
 * the browser's own confirm box there.
 */
export function useConfirmOrNative(): Confirm {
  const confirm = useContext(ConfirmContext);
  return useMemo<Confirm>(() => confirm ?? ((options) => Promise.resolve(window.confirm([options.title, typeof options.message === 'string' ? options.message : ''].filter(Boolean).join('\n\n')))), [confirm]);
}

/**
 * `const confirm = useConfirm(); if (await confirm({ title: 'Delete Asha?', destructive: true })) …`. Resolves true
 * on confirm, false on cancel, Escape or the backdrop. Needs a `ConfirmProvider` above (PortalApp has one).
 */
export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm needs a <ConfirmProvider> (PortalApp and renderPage mount one)');
  return confirm;
}
