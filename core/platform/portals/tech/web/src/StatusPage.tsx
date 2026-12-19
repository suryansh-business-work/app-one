/** Status page: whether visitors can open it and where, what is open now, and the page as they see it. */
import { Card, SectionHeader, useConfirm, usePortal } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { publishStatus, statusPath, str, withdrawStatus, type StatusDesk } from './api.ts';
import { copy, Loaded, Rows, Status, useAct } from './common.tsx';
import { StatusBoard } from './PublicStatus.tsx';

const LIVE = ['monitors', 'incidents', 'maintenance'];

export function StatusPage({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="One page where your customers see whether your services work. It shows the monitors, incidents and planned work you marked as public; its words are under Settings." />
      <Loaded<StatusDesk> path={statusPath(org.slug)} live={LIVE}>{(desk, reload) => <Desk desk={desk} reload={reload} />}</Loaded>
    </Stack>
  );
}

function Desk({ desk, reload }: Readonly<{ desk: StatusDesk; reload: () => void }>) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const { busy, act } = useAct();
  const { link, page, open, quiet, canManage } = desk;
  const publish = async () => {
    if (link && !(await confirm({ title: 'Give the page a new address?', message: 'The address you shared stops working at once.', confirmLabel: 'New address', destructive: true }))) return;
    await act(() => publishStatus(org.slug).then(reload), 'The status page is online.');
  };
  const withdraw = async () => {
    const sure = await confirm({ title: 'Take the page offline?', message: 'Its address stops working at once. Publishing again gives it a new one.', confirmLabel: 'Take offline', destructive: true });
    if (sure) await act(() => withdrawStatus(org.slug).then(reload), 'The status page is offline.');
  };
  return (
    <>
      <Card title="Address">
        {link ? (
          <Stack spacing={1.5}>
            <Link href={link.url} target="_blank" rel="noreferrer" sx={{ overflowWrap: 'anywhere' }}>{link.url}</Link>
            <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
              <Button variant="outlined" color="inherit" onClick={() => void act(() => copy(link.url), 'Copied.')}>Copy address</Button>
              {canManage && <Button color="inherit" disabled={busy} onClick={() => void publish()}>New address</Button>}
              {canManage && <Button color="error" disabled={busy} onClick={() => void withdraw()}>Take offline</Button>}
            </Stack>
          </Stack>
        ) : (
          <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
            <Typography variant="body2">The page is not online yet. {canManage ? 'Publishing gives it an address you can share; anybody with it can read the page.' : 'An owner or admin can publish it.'}</Typography>
            {canManage && <Button variant="contained" color="inherit" disabled={busy} onClick={() => void publish()}>Publish the page</Button>}
          </Stack>
        )}
      </Card>
      {quiet > 0 && <Alert severity="info">{quiet === 1 ? '1 open incident is' : `${quiet} open incidents are`} not on the page. Switch on &quot;On the status page&quot; in the incident to show it.</Alert>}
      <Card title="Open incidents">
        <Rows
          label="Open incidents" head={['Incident', 'State', 'Last update']} empty="No incident is open."
          rows={open.map(({ incident: i, updates }) => ({ key: i.id, cells: [str(i.values.title), <Status key="s" value={i.values.status} />, updates[0]?.message ?? 'No update yet'] }))}
        />
      </Card>
      <Typography variant="h2">What visitors see</Typography>
      {page.services.length === 0 && <Alert severity="info">No monitor is on the page yet. Add a monitor and switch on &quot;On the status page&quot;.</Alert>}
      <StatusBoard page={page} />
    </>
  );
}
