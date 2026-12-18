/**
 * What a mailbox does beyond answering: its word rules, which sort the ticket of an email by what the email says
 * (category, priority, colleague), and its incoming address, where a mail provider forwards the emails to.
 */
import { errorMessage, formatDateTime, FormDialog, notifySuccess, RepeatingRows, StaffPicker, useChoices, useConfirm, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { makeAddress, saveWords, stopAddress, str, type MailAddress, type WordRule } from './api.ts';
import { PRIORITIES, SelectField } from './common.tsx';

type Row = { words: string; category: string; priority: string; assignee: string };

/** The rules a mailbox keeps, as the form shows them. Anything else written into the field is no rule, as on the server. */
export function rowsOf(mailbox: PortalRecord): Row[] {
  try {
    return (JSON.parse(str(mailbox.values.sortingRules)) as WordRule[]).map((r) => ({ ...r, words: r.words.join(', ') }));
  } catch {
    return [];
  }
}

const ruleOf = (row: Row): WordRule => ({ ...row, words: row.words.split(',').map((w) => w.trim()).filter(Boolean) });

export function WordRules({ mailbox, onClose, onDone }: Readonly<{ mailbox: PortalRecord; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const categories = useChoices('tickets', 'category');
  const [rows, setRows] = useState<Row[]>(() => rowsOf(mailbox));
  const [errors, setErrors] = useState<Record<string, string>>({});
  return (
    <FormDialog
      title={`Word rules · ${str(mailbox.values.mailbox)}`}
      description="When an email says one of the words, its ticket is filed as the rule says. The first rule that fits wins. A complaint with the category Grievance also reaches Legal."
      maxWidth="md"
      submitLabel="Save rules"
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        setErrors({});
        await saveWords(org.slug, mailbox.id, rows.map(ruleOf));
        notifySuccess('Word rules saved.');
        onDone();
      }}
    >
      <RepeatingRows<Row>
        label="Rules"
        prefix="rules"
        rows={rows}
        onChange={setRows}
        newRow={() => ({ words: '', category: '', priority: '', assignee: '' })}
        rowTitle={(_, i) => `Rule ${i + 1}`}
        addLabel="Add a rule"
        reorderable
        error={errors.rules}
        renderRow={(row, { set }) => (
          <Stack spacing={1.5}>
            <TextField label="Words, with commas between them" value={row.words} onChange={(e) => set('words', e.target.value)} size="small" fullWidth placeholder="complaint, legal notice" />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <SelectField label="Category" value={row.category} onChange={(v) => set('category', v)} options={categories.offered(row.category)} all="Leave as it is" />
              <SelectField label="Priority" value={row.priority} onChange={(v) => set('priority', v)} options={PRIORITIES} all="Leave as it is" />
            </Stack>
            <StaffPicker label="Give it to" value={row.assignee || null} onChange={(m) => set('assignee', m?.email ?? '')} helperText="Leave empty to keep it in the queue." />
          </Stack>
        )}
      />
    </FormDialog>
  );
}

/**
 * A mailbox's incoming address. It holds a key, so it is shown once, when it is made; a new one replaces it and the
 * old one stops.
 */
export function IncomingAddress({ mailbox, address, onClose, onChanged }: Readonly<{ mailbox: PortalRecord; address: MailAddress | undefined; onClose: () => void; onChanged: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const [url, setUrl] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const act = async (run: () => Promise<void>) => {
    setProblem(null);
    setBusy(true);
    try {
      await run();
      onChanged();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };
  const make = async () => {
    if (address && !await confirm({ title: 'Make a new address?', message: 'The address in use stops at once. Your mail provider needs the new one.', confirmLabel: 'Make a new one' })) return;
    await act(async () => setUrl((await makeAddress(org.slug, mailbox.id)).url));
  };
  const stop = async () => {
    if (!await confirm({ title: 'Stop this address?', message: 'Emails sent to it are refused from now on.', confirmLabel: 'Stop it', destructive: true })) return;
    await act(async () => {
      await stopAddress(org.slug, mailbox.id);
      setUrl(null);
    });
  };
  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    notifySuccess('The address is copied.');
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="incoming-address">
      <DialogTitle id="incoming-address">Incoming address · {str(mailbox.values.mailbox)}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={1.5}>
          <Typography variant="body2">
            Give this address to your mail provider (inbound parse, or a webhook for new emails). Every email it posts here opens or answers a ticket.
          </Typography>
          {url ? (
            <>
              <Alert severity="warning">Copy it now: it is shown once. Whoever has it can send emails into this mailbox.</Alert>
              <TextField label="Address" value={url} size="small" fullWidth slotProps={{ htmlInput: { readOnly: true } }} />
              <Box><Button size="small" onClick={() => void copy(url)}>Copy</Button></Box>
            </>
          ) : address ? (
            <Alert severity="success">
              In use since {formatDateTime(address.since)}. {address.lastUsedAt ? `Last email: ${formatDateTime(address.lastUsedAt)}.` : 'No email came through it yet.'}
            </Alert>
          ) : <Alert severity="info">No address yet.</Alert>}
          {problem && <Alert severity="error">{problem}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose}>Close</Button>
        {address && <Button color="error" disabled={busy} onClick={() => void stop()}>Stop it</Button>}
        <Button variant="contained" color="inherit" disabled={busy} onClick={() => void make()}>{address ? 'Make a new one' : 'Make an address'}</Button>
      </DialogActions>
    </Dialog>
  );
}
