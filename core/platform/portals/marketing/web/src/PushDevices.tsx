/** Push devices: the phones and browsers customers allowed notifications on. */
import { errorMessage, ModuleDataTable, notifyError, notifySuccess, SectionHeader, Stat, useApi, useConfirm, usePortal, type DataColumn, type PortalRecord } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useCallback, useState } from 'react';
import { str } from './api.ts';
import { Problem, useModule } from './common.tsx';
import { removeDevice, summaryPath, type EngagementSummary } from './engagementApi.ts';

const PLATFORMS: Record<string, string> = { web: 'Browsers', ios: 'iPhones and iPads', android: 'Android phones' };

export function PushDevices({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const module = useModule('push-devices');
  const confirm = useConfirm();
  const summary = useApi<EngagementSummary>(summaryPath(org.slug));
  const [version, setVersion] = useState(0);
  const { reload } = summary;

  const columns = useCallback((all: DataColumn<PortalRecord>[]): DataColumn<PortalRecord>[] => {
    const forget = async (d: PortalRecord) => {
      const who = str(d.values.person) || 'This device';
      if (!(await confirm({ title: 'Forget this device?', message: `${who} gets no push notification on it until the app asks again.`, confirmLabel: 'Forget', destructive: true }))) return;
      try {
        await removeDevice(org.slug, d.id);
        notifySuccess('Device forgotten.');
      } catch (e) {
        notifyError(errorMessage(e));
      }
      reload();
      setVersion((n) => n + 1);
    };
    return [
      ...all.filter((c) => !['token', 'key'].includes(c.field)),
      { field: 'forget', header: 'Actions', type: 'actions', render: (d) => <Button size="small" onClick={() => void forget(d)}>Forget</Button> },
    ];
  }, [confirm, org.slug, reload]);

  const s = summary.data;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Phones and browsers customers allowed notifications on. Your app or site adds them by itself." />
      {summary.error && <Problem error={summary.error} retry={summary.reload} />}
      {s && (
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' } }}>
          <Stat label="Devices" value={s.devices} hint={`Of ${s.people} known customers`} />
          {s.platforms.map((p) => <Stat key={p.platform} label={PLATFORMS[p.platform]!} value={p.count} />)}
        </Box>
      )}
      {s?.devices === 0 && <Alert severity="info">No device yet. “Customer inbox” says how your app or site adds one.</Alert>}
      <ModuleDataTable key={version} module={module} tableId="marketing-push-devices" columns={columns} emptyText="No devices yet." />
    </Stack>
  );
}
