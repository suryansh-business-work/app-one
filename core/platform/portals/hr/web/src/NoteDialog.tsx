/** A question with one note: approve or decline something, hold it, cancel it or send it back. */
import { FormDialog, FormText, useSchemaForm } from '@dashapp/platform-ui';
import type { ReactNode } from 'react';
import { noteSchema } from './rules.ts';

type Props = Readonly<{
  title: string;
  description?: string;
  /** The note's label. */
  label: string;
  why?: string;
  submitLabel: string;
  danger?: boolean;
  send: (note?: string) => Promise<unknown>;
  onClose: () => void;
  onDone: () => void;
  children?: ReactNode;
}>;

export function NoteDialog({ label, why, send, onDone, children, ...dialog }: Props) {
  const form = useSchemaForm(noteSchema(why), {
    defaultValues: { note: '' },
    onSubmit: async ({ note }) => {
      await send(note);
      onDone();
    },
  });
  return (
    <FormDialog {...dialog} form={form}>
      {children}
      <FormText name="note" label={label} multiline minRows={2} />
    </FormDialog>
  );
}
