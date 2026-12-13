/**
 * Message logs and payment logs: what was sent on each channel (email, SMS, OTP, WhatsApp) and every payment attempt,
 * filled by the Integrations and Finance portals' events.
 */
import { LogView, SectionHeader, usePortal } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { tone } from './api.ts';

export function MessageLogs({ title }: Readonly<{ title: string }>) {
  const { definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'message-logs')!;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={module.description} />
      <LogView
        module={module}
        tabs={{ field: 'channel', all: 'All channels' }}
        filters={['status', 'purpose']}
        columns={['summary', 'channel', 'status', 'recipient', 'provider', 'sentAt']}
        tone={tone}
        empty="No messages logged yet. They appear here as the Integrations portal sends them."
      />
    </Stack>
  );
}

export function PaymentLogs({ title }: Readonly<{ title: string }>) {
  const { definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'payment-logs')!;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={module.description} />
      <LogView
        module={module}
        tabs={{ field: 'status' }}
        filters={['method']}
        columns={['summary', 'status', 'amount', 'method', 'gateway', 'reference', 'occurredAt']}
        tone={tone}
        empty="No payments logged yet. Paid invoices from the Finance portal appear here."
      />
    </Stack>
  );
}
