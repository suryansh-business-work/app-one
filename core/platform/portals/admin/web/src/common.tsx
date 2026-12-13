/** Pieces every Admin page shares: loading and error states, empty lines, read-only notes and labels. */
import { canManage, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';

// Loading, error and empty states are the shared kit's; re-exported so the pages keep importing them from here.
import { Empty, Loading, Problem } from '@dashapp/platform-ui';

export { Empty, Loading, Problem };

/** Owners and admins change things here; members only read. */
export function useManager(): boolean {
  const { session, org } = usePortal();
  return canManage(session, org);
}

export function ReadOnly() {
  return <Alert severity="info">Only organization owners and admins can change this. You can look but not edit.</Alert>;
}

/** The text of a text field event. */
export const text = (set: (value: string) => void) => (e: { target: { value: string } }) => set(e.target.value);
