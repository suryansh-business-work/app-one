/** Requests: what I asked for and the answers to it. Whoever runs the desk (owners and admins) also sees everyone's below. */
import {
  canManage, Card, FormDate, FormDialog, formatDate, FormSelect, FormText, KeyValues, ModuleSection, SectionHeader, useApi, useChoices, useConfirm, usePortal, useSchemaForm,
  type PortalRecord,
} from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useState } from 'react';
import { minePath, str, type Mine } from './api.ts';
import { Empty, Loaded, Said, Status, tried } from './common.tsx';
import { saveRequest, withdrawRequest } from './people.ts';
import { requestSchema } from './peopleSchemas.ts';

function RequestDialog({ old, onClose, onDone }: Readonly<{ old: PortalRecord | null; onClose: () => void; onDone: () => void }>) {
  const { org } = usePortal();
  const types = useChoices('requests', 'type');
  const priorities = useChoices('requests', 'priority');
  const v = old?.values ?? {};
  const form = useSchemaForm(requestSchema, {
    defaultValues: { title: str(v.title), type: str(v.type), priority: str(v.priority) || 'medium', neededBy: str(v.neededBy), details: str(v.details) },
    onSubmit: async (values) => {
      await saveRequest(org.slug, old, { ...values, neededBy: values.neededBy || null });
      onDone();
    },
  });
  return (
    <FormDialog
      title={old ? 'Change my request' : 'New request'} description={old ? 'Your manager answers it again.' : 'Your manager and the people who handle requests hear of it.'}
      submitLabel={old ? 'Save' : 'Send request'} busyLabel="Sending…" form={form} onClose={onClose}
    >
      <FormText name="title" label="What you need" required autoFocus />
      <FormSelect name="type" label="For" required options={types.offered(str(v.type))} />
      <FormSelect name="priority" label="Priority" options={priorities.options} />
      <FormDate name="neededBy" label="Needed by" />
      <FormText name="details" label="Details" multiline minRows={3} />
    </FormDialog>
  );
}

function RequestCard({ request, onEdit, onChanged }: Readonly<{ request: PortalRecord; onEdit: () => void; onChanged: () => void }>) {
  const { org } = usePortal();
  const types = useChoices('requests', 'type');
  const answers = useChoices('requests', 'managerDecision');
  const confirm = useConfirm();
  const v = request.values;
  const open = v.status === 'open';
  const withdraw = async () => {
    if (!(await confirm({ title: `Withdraw “${str(v.title)}”?`, message: 'You can send a new one later.', confirmLabel: 'Withdraw', destructive: true }))) return;
    if (await tried(() => withdrawRequest(org.slug, request.id))) onChanged();
  };
  return (
    <Card title={str(v.title)} action={<Status value={v.status} />}>
      <Stack spacing={1.5}>
        <KeyValues columns={3} items={[
          ['For', types.label(v.type)], ['Needed by', str(v.neededBy) ? formatDate(str(v.neededBy)) : null], ['Handled by', str(v.assignee)],
          ['Manager’s answer', str(v.managerDecision) ? `${answers.label(v.managerDecision)} by ${str(v.managerBy)}` : 'None yet'],
        ]} />
        <Said>{v.details}</Said>
        <Said label="Manager’s note">{v.managerNote}</Said>
        <Said label="Answer">{v.decisionNote}</Said>
        {(open || v.status === 'in-progress') && (
          <Stack direction="row" spacing={1}>
            {open && <Button size="small" color="inherit" variant="outlined" onClick={onEdit}>Change</Button>}
            <Button size="small" color="inherit" onClick={() => void withdraw()}>Withdraw</Button>
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

export function Requests({ title }: Readonly<{ title: string }>) {
  const { org, session, definition } = usePortal();
  const mine = useApi<Mine>(minePath(org.slug, 'requests'));
  const [writing, setWriting] = useState<PortalRecord | 'new' | null>(null);
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title} description="Ask IT, HR, finance or the office for anything you need, and follow the answer."
        actions={<Button variant="contained" color="inherit" onClick={() => setWriting('new')}>New request</Button>}
      />
      <Loaded state={mine}>
        {({ items }) => (
          <Stack spacing={1.5}>
            {items.length === 0 && <Empty>You have not asked for anything yet.</Empty>}
            {items.map((r) => <RequestCard key={r.id} request={r} onEdit={() => setWriting(r)} onChanged={mine.reload} />)}
          </Stack>
        )}
      </Loaded>
      {canManage(session, org) && <ModuleSection module={definition.modules.find((m) => m.id === 'requests')!} title="Everyone’s requests" />}
      {writing && <RequestDialog old={writing === 'new' ? null : writing} onClose={() => setWriting(null)} onDone={() => { setWriting(null); mine.reload(); }} />}
    </Stack>
  );
}
