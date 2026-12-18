/** A number the server keeps sealed (a bank account): its masked tail, and for owners and admins a Reveal button. */
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { t } from '../i18n/texts.ts';
import { errorMessage } from '../api.ts';
import { canManage, usePortal } from '../context.ts';

type Props = Readonly<{
  /** What the record holds: `•••• 9012`. */
  masked: string;
  /** Asks the server for the full number; the server writes down who asked. */
  reveal: () => Promise<string>;
  /** Where the look is recorded, shown on hover. */
  hint?: string;
}>;

export function RevealNumber({ masked, reveal, hint = t('Shows the full number; who looked is recorded') }: Props) {
  const { session, org } = usePortal();
  const [shown, setShown] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const show = async () => {
    setBusy(true);
    setError(null);
    try {
      setShown(await reveal());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack component="span" direction="row" sx={{ alignItems: 'center', gap: 1, display: 'inline-flex' }}>
      <span>{shown ?? masked}</span>
      {shown === null && masked && canManage(session, org) && <Button size="small" disabled={busy} onClick={() => void show()} title={hint}>{t('Reveal')}</Button>}
      {shown !== null && <Button size="small" onClick={() => setShown(null)}>{t('Hide')}</Button>}
      {error && <Typography component="span" variant="caption" color="error">{error}</Typography>}
    </Stack>
  );
}
