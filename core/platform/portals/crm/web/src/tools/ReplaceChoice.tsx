/**
 * Changes one value for another on every lead that has it (a source, a lost reason, a category, a community type, a
 * dynamic field's option, …), so a value can then be renamed away or removed from its list. Owners and admins only;
 * the leads change in the background and the button next to it shows how far that is.
 */
import { canManage, FormDialog, JobsDrawer, Loading, notifySuccess, Problem, useApi, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { leadCount } from '../common.tsx';
import { choicesPath, replaceChoice, type Choices } from './api.ts';

function ReplaceDialog({ onClose }: Readonly<{ onClose: () => void }>) {
  const org = usePortal().org.slug;
  const data = useApi<Choices>(choicesPath(org));
  const [draft, setDraft] = useState({ field: '', from: '', to: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const used = (data.data?.fields ?? []).filter((f) => f.held.length > 0);
  const field = used.find((f) => f.id === draft.field);
  const set = (patch: Partial<typeof draft>) => { setErrors({}); setDraft({ ...draft, ...patch }); };
  const ready = Boolean(draft.field && draft.from && draft.to);

  return (
    <FormDialog
      title="Change a value on leads"
      description="Every lead with the first value gets the second one, in the background. Nothing else on the leads changes."
      submitLabel="Change"
      busyLabel="Starting…"
      disabled={!ready}
      onClose={onClose}
      onFieldErrors={setErrors}
      onSubmit={async () => {
        const job = await replaceChoice(org, draft);
        notifySuccess(`Changing ${leadCount(job.total ?? 0)} in the background.`);
        onClose();
      }}
    >
      {data.loading && !data.data && <Loading />}
      {data.error && !data.data && <Problem error={data.error} retry={data.reload} />}
      {data.data && used.length === 0 && <Typography variant="body2">No lead has a value from a list yet.</Typography>}
      {used.length > 0 && (
        <Stack spacing={2}>
          <TextField
            select size="small" label="What to change" value={draft.field} onChange={(e) => set({ field: e.target.value, from: '', to: '' })}
            error={Boolean(errors.field)} helperText={errors.field}
          >
            {used.map((f) => <MenuItem key={f.id} value={f.id}>{f.label}</MenuItem>)}
          </TextField>
          <TextField
            select size="small" label="Value now" value={draft.from} disabled={!field} onChange={(e) => set({ from: e.target.value, to: '' })}
            error={Boolean(errors.from)} helperText={errors.from}
          >
            {(field?.held ?? []).map((h) => (
              <MenuItem key={h.value} value={h.value}>{`${h.label} (${leadCount(h.leads)}${h.offered ? '' : ', no longer offered'})`}</MenuItem>
            ))}
          </TextField>
          <TextField
            select size="small" label="Change it to" value={draft.to} disabled={!draft.from} onChange={(e) => set({ to: e.target.value })}
            error={Boolean(errors.to)} helperText={errors.to}
          >
            {(field?.options ?? []).filter((o) => o.value !== draft.from).map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
          </TextField>
        </Stack>
      )}
    </FormDialog>
  );
}

/** The button that opens it, with the changes that run now; nothing for someone who may not. */
export function ReplaceChoice() {
  const { session, org } = usePortal();
  const [open, setOpen] = useState(false);
  if (!canManage(session, org)) return null;
  return (
    <Stack direction="row" spacing={1}>
      <JobsDrawer kind="lead-choices" title="Value changes" />
      <Button variant="outlined" color="inherit" onClick={() => setOpen(true)}>Change a value on leads</Button>
      {open && <ReplaceDialog onClose={() => setOpen(false)} />}
    </Stack>
  );
}
