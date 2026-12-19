import { Alert, Button, Stack } from '@mui/material';
import type { SetupForm } from './useSetupForm.ts';

/** The message and buttons under both login page forms. `onReset`: there is something saved to remove. */
export function SetupActions({ setup, onReset }: Readonly<{ setup: SetupForm; onReset?: (() => void) | undefined }>) {
  const { message, dirty, busy } = setup;
  return (
    <>
      {message && !(message.kind === 'success' && dirty) && (
        <Alert
          severity={message.kind === 'stale' ? 'warning' : message.kind} role={message.kind === 'success' ? 'status' : 'alert'}
          action={message.kind === 'stale' ? <Button disabled={busy} onClick={() => void setup.reload()}>Reload</Button> : undefined}
        >
          {message.text}
        </Alert>
      )}
      <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }}>
        <Button type="submit" variant="contained" disabled={!dirty || busy}>{setup.saving ? 'Saving…' : 'Save changes'}</Button>
        {dirty && <Button variant="outlined" disabled={busy} onClick={setup.discard}>Discard changes</Button>}
        {onReset && <Button color="error" disabled={busy} onClick={onReset}>Reset to default…</Button>}
      </Stack>
    </>
  );
}
