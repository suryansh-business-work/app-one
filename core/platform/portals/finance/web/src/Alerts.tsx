/** Alert settings: who hears about which money event and where, and a test message for each, so the team sees where it arrives. */
import { Card, SectionHeader, useApi, useChoices, usePortal, type PortalRecord } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { listPath, str, type RecordPage } from './api.ts';
import { attempt, Loaded, Log, Rows, useManager } from './common.tsx';
import { testAlert } from './desk.ts';

export function Alerts({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const manager = useManager();
  const rules = useApi<RecordPage>(listPath(org.slug, 'alert-rules', { enabled: 'true' }, 'name'));
  const events = useChoices('alert-rules', 'event');
  const channels = useChoices('alert-rules', 'channel');
  const name = (r: PortalRecord) => str(r.values.name);
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Each alert goes out once per payment, refund, order or payout it is about." />
      <Log module="alert-rules" title="Alerts" />
      <Card title="Try an alert" action={<Button size="small" color="inherit" onClick={rules.reload}>Reload</Button>}>
        <Loaded from={rules}>
          {(d) => (
            <Rows
              label="Alerts to try" rows={d.items} keyOf={(r) => r.id} empty="No alert is turned on."
              columns={[
                { label: 'Alert', value: name }, { label: 'When', value: (r) => events.label(r.values.event) },
                { label: 'Goes to', value: (r) => `${channels.label(r.values.channel)}: ${str(r.values.destination)}` },
              ]}
              action={(r) => manager && (
                <Button size="small" aria-label={`Send a test of ${name(r)}`} onClick={() => void attempt(() => testAlert(org.slug, r.id), `A test of ${name(r)} is on its way.`, () => undefined)}>Send a test</Button>
              )}
            />
          )}
        </Loaded>
      </Card>
    </Stack>
  );
}
