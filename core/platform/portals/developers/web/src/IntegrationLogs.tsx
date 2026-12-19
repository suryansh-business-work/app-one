/**
 * Integration logs: what went in and out besides the key API (endpoint tests, webhook deliveries, email, messages, website
 * forms and calls of AI apps), with what was sent and answered. Secrets and contact details are masked before they are
 * stored.
 */
import { LogView, SectionHeader, usePortal, type Tone } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';

const STATUS_TONE: Record<string, Tone> = { success: 'good', failed: 'bad', retrying: 'warn', skipped: 'neutral' };
export const logTone = (field: string, value: string): Tone | undefined => (field === 'status' ? STATUS_TONE[value] : field === 'kind' ? 'info' : undefined);

export function IntegrationLogs({ title }: Readonly<{ title: string }>) {
  const { definition } = usePortal();
  const module = definition.modules.find((m) => m.id === 'integration-logs')!;
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description={`${module.description} Secrets and contact details are masked. Kept for 180 days.`} />
      <LogView
        module={module}
        tabs={{ field: 'status' }}
        filters={['kind', 'origin']}
        columns={['occurredAt', 'summary', 'kind', 'status', 'integration', 'correlationId', 'durationMs']}
        tone={logTone}
        empty="No integration calls logged yet."
      />
    </Stack>
  );
}
