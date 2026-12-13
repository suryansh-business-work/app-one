/** A sealed bank account number: the masked tail, and for owners and admins a Reveal action (each reveal is audited). */
import { canManage, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { hrPost } from '../api.ts';

type Props = Readonly<{
  /** What the record holds: `•••• 9012`. */
  masked: string;
  /** The HR route that answers `{ accountNumber }`: `employees/<id>/bank/reveal` or `bank-requests/<id>/reveal`. */
  path: string;
}>;

export function RevealNumber({ masked, path }: Props) {
  const { session, org } = usePortal();
  const [shown, setShown] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reveal = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await hrPost<{ accountNumber: string }>(org.slug, path);
      setShown(r.accountNumber);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The number could not be shown.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack component="span" direction="row" sx={{ alignItems: 'center', gap: 1, display: 'inline-flex' }}>
      <span>{shown ?? masked}</span>
      {shown === null && masked && canManage(session, org) && (
        <Button size="small" disabled={busy} onClick={() => void reveal()} title="Shows the full number; the view is recorded in the employee's history">
          Reveal
        </Button>
      )}
      {shown !== null && <Button size="small" onClick={() => setShown(null)}>Hide</Button>}
      {error && <Typography component="span" variant="caption" color="error">{error}</Typography>}
    </Stack>
  );
}
