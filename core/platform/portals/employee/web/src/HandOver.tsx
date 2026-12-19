/** Handing over approvals: who answers leave and requests for me while I am away, and for whom I stand in. */
import {
  Card, FormAutocomplete, FormDate, FormDialog, formatDate, FormText, SectionHeader, StatusChip, useApi, useConfirm, usePortal, useSchemaForm, type Tone,
} from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { str } from './api.ts';
import { Empty, Loaded, Said, tried } from './common.tsx';
import { endHandOver, handOver, handOversPath, type HandOver as Item, type HandOvers } from './people.ts';
import { handOverSchema } from './peopleSchemas.ts';

const STATE: Record<Item['state'], [string, Tone]> = { planned: ['Planned', 'info'], running: ['Running', 'good'], over: ['Over', 'neutral'] };

function NewDialog({ page, onClose, onDone }: Readonly<{ page: HandOvers; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const form = useSchemaForm(handOverSchema(page.today), {
    defaultValues: { toEmail: '', startDate: page.today, endDate: page.today, note: '' },
    onSubmit: async (values) => {
      await handOver(org.slug, values);
      onDone();
    },
  });
  return (
    <FormDialog
      title="Hand over approvals" description="Your colleague answers leave, requests and checklist steps of your team for you. Goals and reviews stay with you."
      submitLabel="Hand over" busyLabel="Saving…" form={form} onClose={onClose}
    >
      <FormAutocomplete name="toEmail" label="To" required options={page.colleagues.map((c) => ({ value: c.email, label: [c.name ?? c.email, c.jobTitle].filter(Boolean).join(', ') }))} />
      <FormDate name="startDate" label="First day" required />
      <FormDate name="endDate" label="Last day" required />
      <FormText name="note" label="Note for them" multiline minRows={2} />
    </FormDialog>
  );
}

export function HandOver({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const state = useApi<HandOvers>(handOversPath(org.slug));
  const [adding, setAdding] = useState(false);
  const end = async (d: Item) => {
    if (!(await confirm({ title: 'End this hand-over?', message: 'You answer for your team again at once.', confirmLabel: 'End it' }))) return;
    if (await tried(() => endHandOver(org.slug, d.id))) state.reload();
  };
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="While you are away, a colleague can answer the leave and the requests of your team." />
      <Loaded state={state}>
        {(p) => {
          const nameOf = (email: string) => p.colleagues.find((c) => c.email.toLowerCase() === email.toLowerCase())?.name ?? email;
          return (
            <Stack spacing={2}>
              {p.standsInFor.length > 0 && <Alert severity="info">{`Today you answer for ${p.standsInFor.map(nameOf).join(', ')}. What waits is on My team.`}</Alert>}
              {p.reports === 0 ? <Empty>Nobody reports to you, so there is nothing to hand over.</Empty> : (
                <div><Button variant="contained" color="inherit" onClick={() => setAdding(true)}>Hand over approvals</Button></div>
              )}
              {p.items.map((d) => (
                <Card key={d.id} title={nameOf(str(d.values.toEmail))} action={<StatusChip label={STATE[d.state][0]} tone={STATE[d.state][1]} />}>
                  <Stack spacing={1}>
                    <Typography variant="body2">{`${formatDate(str(d.values.startDate))} – ${formatDate(str(d.values.endDate))}`}</Typography>
                    <Said label="Note">{d.values.note}</Said>
                    {d.state !== 'over' && <div><Button size="small" color="inherit" variant="outlined" onClick={() => void end(d)}>End it</Button></div>}
                  </Stack>
                </Card>
              ))}
              {adding && <NewDialog page={p} onClose={() => setAdding(false)} onDone={() => { setAdding(false); state.reload(); }} />}
            </Stack>
          );
        }}
      </Loaded>
    </Stack>
  );
}
