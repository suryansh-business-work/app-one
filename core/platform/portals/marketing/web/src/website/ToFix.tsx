/** What the team should look at: campaigns in each other's way, one nobody sees, leads nobody answered. */
import { useApi, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { Empty, Loading, Problem } from '../common.tsx';
import { issuesPath, type Issue } from './api.ts';

export function ToFix({ onOpen }: Readonly<{ onOpen: (id: string) => void }>) {
  const { org } = usePortal();
  const issues = useApi<{ items: Issue[] }>(issuesPath(org.slug));
  if (!issues.data) return issues.error ? <Problem error={issues.error} retry={issues.reload} /> : <Loading />;
  if (issues.data.items.length === 0) return <Empty>Nothing needs a look.</Empty>;
  return (
    <Stack component="ul" spacing={1} sx={{ m: 0, p: 0, listStyle: 'none' }} aria-label="To fix">
      {issues.data.items.map((i) => (
        <li key={`${i.campaign}${i.text}`}>
          <Alert severity={i.level} action={i.campaign && <Button color="inherit" onClick={() => onOpen(i.campaign)} aria-label={`Open ${i.name}`}>Open</Button>}>{i.name && <strong>{i.name}: </strong>}{i.text}</Alert>
        </li>
      ))}
    </Stack>
  );
}
