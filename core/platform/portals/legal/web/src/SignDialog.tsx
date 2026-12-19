/** The signed-in person signs a document or contract, in one of the ways the organization allows. */
import { FormDialog, uploadFile, useApi, usePortal, useSchemaForm, type PortalRecord } from '@dashapp/platform-ui';
import Link from '@mui/material/Link';
import { useRef } from 'react';
import { api, str, type Standing } from './api.ts';
import { methodOf, signatureSchema } from './schemas.ts';
import { METHODS, pictureOf, SignatureFields, signatureStart } from './signature.tsx';

type Props = Readonly<{
  module: 'documents' | 'contracts';
  record: PortalRecord;
  onClose: () => void;
  onSigned: (record: PortalRecord) => void;
}>;

export function SignDialog({ module, record, onClose, onSigned }: Props) {
  const { org, session } = usePortal();
  const standing = useApi<Standing>(api.standing(org.slug, module, record.id));
  const methods = standing.data?.methods ?? METHODS;
  const pad = useRef<HTMLCanvasElement>(null);
  const form = useSchemaForm(signatureSchema(methods), {
    defaultValues: signatureStart(session.user.name),
    onSubmit: async ({ signature, ...who }) => {
      const method = methodOf(signature, methods);
      const stored = await uploadFile(org.slug, await pictureOf(signature, method, pad), { module, field: 'signatures' });
      onSigned(await api.sign(org.slug, module, record.id, { ...who, method, signature: { id: stored.id } }));
    },
  });
  const what = module === 'documents' ? 'document' : 'contract';

  return (
    <FormDialog
      title={`Sign “${str(record.values.title)}”`}
      description={`Once everyone has signed, the ${what} is locked and can no longer be edited.`}
      submitLabel="Sign"
      busyLabel="Signing…"
      maxWidth="md"
      onClose={onClose}
      form={form}
    >
      <Link href={api.pdf(org.slug, module, record.id)} variant="body2">Read it as a PDF before you sign</Link>
      <SignatureFields methods={methods} pad={pad} />
    </FormDialog>
  );
}
