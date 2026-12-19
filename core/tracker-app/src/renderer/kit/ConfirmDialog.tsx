import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material';
import { useId } from 'react';
import { t } from '../../shared/texts.ts';
import { useAction } from '../bridge.tsx';
import { ErrorLine } from './layout.tsx';

type Props = Readonly<{ title: string; text: string; action: string; onConfirm: () => Promise<unknown>; onClose: () => void }>;

/** Asks before something that cannot be taken back. The safe answer has the focus. */
export function ConfirmDialog({ title, text, action, onConfirm, onClose }: Props) {
  const { busy, error, run } = useAction();
  const [heading, words] = [useId(), useId()];
  const confirm = async () => {
    if (await run(onConfirm)) onClose();
  };
  return (
    <Dialog open onClose={onClose} role="alertdialog" aria-labelledby={heading} aria-describedby={words} maxWidth="xs" fullWidth>
      <DialogTitle id={heading}>{title}</DialogTitle>
      <DialogContent>
        <DialogContentText id={words} sx={{ mb: error ? 2 : 0 }}>{text}</DialogContentText>
        <ErrorLine text={error} />
      </DialogContent>
      <DialogActions>
        <Button autoFocus onClick={onClose}>{t('app.cancel')}</Button>
        <Button variant="contained" color="error" loading={busy} onClick={() => void confirm()}>{action}</Button>
      </DialogActions>
    </Dialog>
  );
}
