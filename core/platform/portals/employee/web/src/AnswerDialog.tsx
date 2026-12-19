/** A manager's answer on someone's leave or request: approve with an optional note, or decline and say why. */
import { FormDialog, FormText, useSchemaForm } from '@dashapp/platform-ui';
import { answerSchema } from './peopleSchemas.ts';

export type Decision = 'approved' | 'declined';
type Props = Readonly<{
  /** "leave", "request". */
  what: string;
  about: string;
  decision: Decision;
  send: (body: { decision: Decision; note: string }) => Promise<unknown>;
  onClose: () => void;
  onDone: () => void;
}>;

export function AnswerDialog({ what, about, decision, send, onClose, onDone }: Props) {
  const yes = decision === 'approved';
  const form = useSchemaForm(answerSchema, {
    defaultValues: { decision, note: '' },
    onSubmit: async (values) => {
      await send(values);
      onDone();
    },
  });
  return (
    <FormDialog
      title={yes ? `Approve this ${what}?` : `Decline this ${what}?`} description={about} submitLabel={yes ? `Approve ${what}` : `Decline ${what}`} busyLabel="Sending…"
      danger={!yes} form={form} onClose={onClose}
    >
      <FormText name="note" label={yes ? 'Note (optional)' : 'Why'} multiline minRows={2} />
    </FormDialog>
  );
}
