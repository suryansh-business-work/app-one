/**
 * Changes one value for another on every lead that has it (a source, a lost reason, a category, a community type, a
 * dynamic field's option, …), so a value can then be renamed away or removed from its list. Owners and admins only;
 * the leads change in the background and the button next to it shows how far that is.
 */
import { canManage, FormDialog, FormSelect, JobsDrawer, Loading, notifySuccess, Problem, useApi, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { leadCount } from '../common.tsx';
import { replaceSchema } from '../schemas.ts';
import { choicesPath, replaceChoice, type Choices } from './api.ts';

function ReplaceDialog({ onClose }: Readonly<{ onClose: () => void }>) {
  const org = usePortal().org.slug;
  const data = useApi<Choices>(choicesPath(org));
  const form = useSchemaForm(replaceSchema, {
    defaultValues: { field: '', from: '', to: '' },
    onSubmit: async (values) => {
      const job = await replaceChoice(org, values);
      notifySuccess(`Changing ${leadCount(job.total ?? 0)} in the background.`);
      onClose();
    },
  });
  const draft = form.watch();
  const used = (data.data?.fields ?? []).filter((f) => f.held.length > 0);
  const field = used.find((f) => f.id === draft.field);
  const clear = (...names: ('from' | 'to')[]) => { for (const name of names) form.setValue(name, ''); };

  return (
    <FormDialog
      title="Change a value on leads"
      description="Every lead with the first value gets the second one, in the background. Nothing else on the leads changes."
      submitLabel="Change"
      busyLabel="Starting…"
      form={form}
      disabled={used.length === 0}
      onClose={onClose}
    >
      {data.loading && !data.data && <Loading />}
      {data.error && !data.data && <Problem error={data.error} retry={data.reload} />}
      {data.data && used.length === 0 && <Typography variant="body2">No lead has a value from a list yet.</Typography>}
      {used.length > 0 && (
        <Stack spacing={2}>
          <FormSelect name="field" size="small" label="What to change" options={used.map((f) => ({ value: f.id, label: f.label }))} onChange={() => clear('from', 'to')} />
          <FormSelect
            name="from" size="small" label="Value now" disabled={!field} onChange={() => clear('to')}
            options={(field?.held ?? []).map((h) => ({ value: h.value, label: `${h.label} (${leadCount(h.leads)}${h.offered ? '' : ', no longer offered'})` }))}
          />
          <FormSelect name="to" size="small" label="Change it to" disabled={!draft.from} options={(field?.options ?? []).filter((o) => o.value !== draft.from)} />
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
