/** The Back in stock section: who waits for what, and a button that writes to everyone whose product is back. */
import { ModuleDataTable, notifyError, notifySuccess, errorMessage, request, SectionHeader, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { useRef, useState } from 'react';
import { useShop } from './common.tsx';

export function StockAlertsPage({ title }: Readonly<{ title: string }>) {
  const { api } = useShop();
  const module = usePortal().definition.modules.find((m) => m.id === 'stock-alerts')!;
  const reload = useRef<(() => void) | null>(null);
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const { sent } = await request<{ sent: number }>(`${api}/alerts/send`, { method: 'POST', body: {} });
      notifySuccess(sent ? `Emails on their way: ${sent}` : 'Nothing anyone waits for is back yet.');
      reload.current?.();
    } catch (error) {
      notifyError(errorMessage(error));
    }
    setBusy(false);
  };
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description={`${module.description} They are told within minutes after it is back.`}
        actions={<Button variant="contained" color="inherit" disabled={busy} onClick={() => void send()}>Tell them now</Button>} />
      <ModuleDataTable module={module} tableId="ecomm-stock-alerts" refetchRef={reload} searchPlaceholder="Search email or SKU" emptyText="Nobody waits for anything." />
    </Stack>
  );
}
