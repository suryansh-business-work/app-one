/** People: everyone on record; `?employee=<id>` opens a profile, `?hire=1` the hire (`&email=` fills in the work email). */
import { SectionHeader, TAB_PARAM } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { useSearchParams } from 'react-router-dom';
import { NoAccess, useHr } from '../common.tsx';
import { Directory } from './Directory.tsx';
import { HireWizard } from './HireWizard.tsx';
import { Profile } from './Profile.tsx';

export function People({ title }: Readonly<{ title: string }>) {
  const { org, canAct } = useHr();
  const [params, setParams] = useSearchParams();
  const employee = params.get('employee');
  if (!canAct) return <Stack spacing={2}><SectionHeader title={title} /><NoAccess /></Stack>;
  if (params.get('hire')) return <HireWizard org={org} email={params.get('email') ?? ''} onCancel={() => setParams({})} onDone={(e) => setParams({ employee: e.id })} />;
  /** Opens a profile on its first tab, or goes back to the list as it was. */
  const open = (id: string | null) => setParams((current) => {
    const next = new URLSearchParams(current);
    next.delete(TAB_PARAM);
    if (id) next.set('employee', id);
    else next.delete('employee');
    return next;
  });
  if (employee) return <Profile key={employee} org={org} id={employee} canAct={canAct} onBack={() => open(null)} />;
  return <Directory title={title} org={org} onOpen={open} onHire={() => setParams({ hire: '1' })} />;
}
