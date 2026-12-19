/** Questions people handed to the admins: managers answer them, everybody else follows their own. */
import { CodeBlock, DetailDrawer, FormDialog, KeyValues, ModuleDataTable, SectionHeader, StatusChip, useConfirm, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useRef, useState } from 'react';
import { str } from './api.ts';
import { answerHandover, closeHandover } from './assistantApi.ts';
import { Bubble, useFields, Words } from './assistantParts.tsx';
import { answerSchema } from './assistantSchemas.ts';
import { useAct, useIsAdmin, when } from './common.tsx';

function AnswerDialog({ record, onDone, onClose }: Readonly<{ record: PortalRecord; onDone: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const f = useFields({ answer: '' }, answerSchema);
  return (
    <FormDialog
      title="Answer" submitLabel="Send" description={`${str(record.values.person)} gets your answer by email and in their chat.`} onClose={onClose} onFieldErrors={f.setErrors}
      onSubmit={async () => {
        const v = f.checked();
        if (!v) return;
        await answerHandover(org.slug, record.id, v.answer);
        onDone();
      }}
    >
      <Words>{str(record.values.need)}</Words>
      {f.text('answer', 'Your answer', { rows: 5 })}
    </FormDialog>
  );
}

/** One handed over question with what can be done about it. */
function Handover({ record: r, onChanged, onClose }: Readonly<{ record: PortalRecord; onChanged: () => void; onClose: () => void }>) {
  const { org } = usePortal();
  const admin = useIsAdmin();
  const act = useAct();
  const confirm = useConfirm();
  const [answering, setAnswering] = useState(false);
  const v = r.values;
  const open = v.status === 'open';
  const close = async () => {
    const yes = await confirm({ title: 'Close without an answer?', message: 'Nobody is told. The question stays in the list.', confirmLabel: 'Close it' });
    if (yes && await act(() => closeHandover(org.slug, r.id), 'Closed.')) onChanged();
  };
  return (
    <DetailDrawer
      open onClose={onClose} title={str(v.title)} subtitle={`${str(v.person)}, ${when(r.createdAt)}`}
      footer={open && (
        <>
          <Button color="inherit" onClick={() => void close()}>Close without an answer</Button>
          {admin && <Button variant="contained" onClick={() => setAnswering(true)}>Answer</Button>}
        </>
      )}
    >
      <Stack spacing={2}>
        <KeyValues items={[['Status', <StatusChip key="s" label={open ? 'Waiting' : v.status === 'answered' ? 'Answered' : 'Closed'} tone={open ? 'warn' : 'good'} />], ['Answered by', str(v.answeredBy)]]} />
        <Bubble who="What is needed"><Words>{str(v.need)}</Words></Bubble>
        {str(v.answer) && <Bubble who={`Answer, ${when(str(v.answeredAt))}`} mine><Words>{str(v.answer)}</Words></Bubble>}
        {str(v.conversation) && <CodeBlock label="The chat they sent along" text={str(v.conversation)} />}
      </Stack>
      {answering && <AnswerDialog record={r} onClose={() => setAnswering(false)} onDone={onChanged} />}
    </DetailDrawer>
  );
}

export function AssistantHandovers({ title }: Readonly<{ title: string }>) {
  const { definition } = usePortal();
  const admin = useIsAdmin();
  const reload = useRef<(() => void) | null>(null);
  const [open, setOpen] = useState<PortalRecord | null>(null);
  const module = definition.modules.find((m) => m.id === 'assistant-handovers')!;
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description={admin ? 'Questions the assistant could not settle. You read the chat only when the person sent it along.' : 'What you asked the owners and admins from a chat, and their answers.'}
      />
      <ModuleDataTable module={module} tableId="ai.assistant-handovers" refetchRef={reload} onRowClick={setOpen} emptyText="Nothing was handed over yet." />
      {open && <Handover record={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); reload.current!(); }} />}
    </Stack>
  );
}
