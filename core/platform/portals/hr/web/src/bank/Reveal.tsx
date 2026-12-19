/** A sealed bank account number of HR: the masked tail, and for owners and admins a Reveal action (each is audited). */
import { RevealNumber as Sealed, usePortal } from '@dashapp/platform-ui';
import { hrPost } from '../api.ts';

type Props = Readonly<{
  /** What the record holds: `•••• 9012`. */
  masked: string;
  /** The HR route that answers `{ accountNumber }`: `employees/<id>/bank/reveal` or `bank-requests/<id>/reveal`. */
  path: string;
}>;

export function RevealNumber({ masked, path }: Props) {
  const { org } = usePortal();
  return (
    <Sealed
      masked={masked}
      reveal={async () => (await hrPost<{ accountNumber: string }>(org.slug, path)).accountNumber}
      hint="Shows the full number; the view is recorded in the employee's history"
    />
  );
}
