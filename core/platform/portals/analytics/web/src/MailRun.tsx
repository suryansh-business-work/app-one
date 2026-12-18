import { StatusChip, type Tone } from '@dashapp/platform-ui';
import Typography from '@mui/material/Typography';
import type { MailRun } from './api.ts';
import { when } from './format.ts';

const ENDED: Record<NonNullable<MailRun['status']>, [string, Tone]> = {
  queued: ['Waiting to go out', 'info'],
  sent: ['Sent', 'good'],
  skipped: ['Skipped', 'neutral'],
  failed: ['Failed', 'bad'],
};

/** When a mail last went out, how that ended and why it failed. */
export function LastRun({ run }: Readonly<{ run: MailRun | undefined }>) {
  return (
    <>
      {when(run?.lastSentAt)}
      {run?.status && <> <StatusChip label={ENDED[run.status][0]} tone={ENDED[run.status][1]} /></>}
      {run?.error && <Typography variant="caption" component="div" color="error">{run.error}</Typography>}
    </>
  );
}
