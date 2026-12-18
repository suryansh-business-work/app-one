/** The transcript of a ticket or a chat: a text file, a Word file, or an email to the customer or someone else. */
import { check, FormDialog, notifySuccess, z } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { emailTranscript } from './api.ts';

const toSchema = z.object({ to: z.string().trim().regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email') });

/** `path`: the ticket's or chat's own API path. */
export function TranscriptMenu({ path, email }: Readonly<{ path: string; email: string }>) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [mailing, setMailing] = useState(false);
  const close = () => setAnchor(null);
  return (
    <>
      <Button size="small" color="inherit" aria-haspopup="menu" onClick={(e) => setAnchor(e.currentTarget)}>Transcript</Button>
      <Menu anchorEl={anchor} open={anchor !== null} onClose={close}>
        <MenuItem component="a" href={`${path}/transcript?format=txt`} onClick={close}>Text file</MenuItem>
        <MenuItem component="a" href={`${path}/transcript?format=docx`} onClick={close}>Word file</MenuItem>
        <MenuItem onClick={() => { close(); setMailing(true); }}>Email it…</MenuItem>
      </Menu>
      {mailing && <EmailDialog path={path} email={email} onClose={() => setMailing(false)} />}
    </>
  );
}

function EmailDialog({ path, email, onClose }: Readonly<{ path: string; email: string; onClose: () => void }>) {
  const [to, setTo] = useState(email);
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title="Email the transcript"
      description="The messages without internal notes."
      submitLabel="Send"
      busyLabel="Sending…"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const checked = check(toSchema, { to });
        if (!checked.ok) return { fields: checked.errors };
        const sent = await emailTranscript(path, checked.value.to);
        notifySuccess(`The transcript is on its way to ${sent.to}.`);
        onClose();
      }}
    >
      <TextField label="Send to" value={to} onChange={(e) => setTo(e.target.value)} size="small" error={Boolean(errors.to)} helperText={errors.to} />
    </FormDialog>
  );
}
