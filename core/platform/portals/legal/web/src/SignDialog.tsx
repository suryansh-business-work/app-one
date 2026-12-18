/** The signed-in person signs a document or contract, in one of the ways the organization allows. */
import { FormDialog, uploadFile, useApi, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Link from '@mui/material/Link';
import { api, str, type Standing } from './api.ts';
import { METHODS, SignatureFields, useSignature } from './signature.tsx';

type Props = Readonly<{
  module: 'documents' | 'contracts';
  record: PortalRecord;
  onClose: () => void;
  onSigned: (record: PortalRecord) => void;
}>;

export function SignDialog({ module, record, onClose, onSigned }: Props) {
  const { org, session } = usePortal();
  const standing = useApi<Standing>(api.standing(org.slug, module, record.id));
  const signature = useSignature(session.user.name, '', standing.data?.methods ?? METHODS);
  const what = module === 'documents' ? 'document' : 'contract';

  return (
    <FormDialog
      title={`Sign “${str(record.values.title)}”`}
      description={`Once everyone has signed, the ${what} is locked and can no longer be edited.`}
      submitLabel="Sign"
      busyLabel="Signing…"
      maxWidth="md"
      onClose={onClose}
      onFieldErrors={signature.form.setErrors}
      onSubmit={async () => {
        const made = await signature.sign();
        if ('fields' in made) return made;
        const stored = await uploadFile(org.slug, made.image, { module, field: 'signatures' });
        onSigned(await api.sign(org.slug, module, record.id, { ...made.by, signature: { id: stored.id } }));
      }}
    >
      <Link href={api.pdf(org.slug, module, record.id)} variant="body2">Read it as a PDF before you sign</Link>
      <SignatureFields of={signature} />
    </FormDialog>
  );
}
