import { TextField } from '@mui/material';
import { z } from 'zod';
import { resetSchema } from '../../../server/account/schemas.ts';
import { api } from '../../api.ts';
import { ConfirmDialog } from './ConfirmDialog.tsx';

const fields = z.object({ reason: resetSchema.shape.reason });

/** For someone who lost their phone: their second step goes, they are signed out everywhere and get an email with the reason. */
export function ResetTwoFactorDialog<T>({ email, path, onClose, onDone }: Readonly<{ email: string; path: string; onClose: () => void; onDone: (result: T) => void }>) {
  return (
    <ConfirmDialog
      title="Reset two-step sign-in?" action="Reset" danger onClose={onClose}
      text={<>Check first that it is really them: call them, or meet. <strong>{email}</strong> is signed out everywhere and gets an email with your reason.</>}
      extra={{ schema: fields, values: { reason: '' }, fields: (form) => <TextField label="Reason" placeholder="Lost the phone, checked by video call" slotProps={{ inputLabel: { shrink: true } }} {...form.field('reason')} /> }}
      onConfirm={async (values) => onDone(await api<T>(path, { method: 'POST', body: { ...values, email } }))}
    />
  );
}
