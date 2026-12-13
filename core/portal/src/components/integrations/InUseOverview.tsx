import ErrorOutline from '@mui/icons-material/ErrorOutlineOutlined';
import WarningAmber from '@mui/icons-material/WarningAmber';
import { Box, Button, Card, Stack, Typography } from '@mui/material';
import { getDef, type GroupDef, type SlotDef, type SlotId } from '../../../server/catalog/index.ts';
import type { IntegrationState } from '../../../server/integrations.ts';
import { BrandIcon } from './BrandIcon.tsx';

export type SlotSummary = { status: 'in-use' | 'default-off' | 'none'; inUse: IntegrationState | null; chosen: IntegrationState | null; active: number };

/** What a slot uses, from the integrations of one scope (same rules as server/integrationDefaults.ts). */
export function summarizeSlot(states: readonly IntegrationState[], slot: SlotId): SlotSummary {
  const members = states.filter((state) => state.slot === slot);
  const chosen = members.find((state) => state.isDefault) ?? null;
  const active = members.filter((state) => state.enabled).length;
  if (!chosen) return { status: 'none', inUse: null, chosen: null, active };
  return { status: chosen.enabled ? 'in-use' : 'default-off', inUse: chosen.enabled ? chosen : null, chosen, active };
}

/** One line for a slot header: "In use: Postal", "Default is off", or "Nothing set up". */
export function SlotStatusText({ summary }: Readonly<{ summary: SlotSummary }>) {
  if (summary.status === 'in-use' && summary.inUse) return <Typography variant="body2" sx={{ fontWeight: 700 }}>In use: {getDef(summary.inUse.id)?.name ?? summary.inUse.id}</Typography>;
  if (summary.status === 'default-off') {
    return (
      <Typography variant="body2" color="warning.main" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <WarningAmber fontSize="small" /> Default is off: nothing in this slot is used ({getDef(summary.chosen?.id ?? '')?.name ?? 'the default'} is turned off).
      </Typography>
    );
  }
  return <Typography variant="body2" color="text.secondary">Nothing set up</Typography>;
}

type Props = Readonly<{ groups: Array<{ group: GroupDef; slots: SlotDef[] }>; states: IntegrationState[]; onOpen: (group: GroupDef['id'], slot: SlotId) => void }>;

/** Every slot with the integration it uses, or what is missing, with a link to the slot. */
export function InUseOverview({ groups, states, onOpen }: Props) {
  return (
    <Stack spacing={2.5}>
      <Typography variant="body2" color="text.secondary">
        Each slot uses one integration: its default, when it is active. Make an integration the default on its card.
      </Typography>
      {groups.map(({ group, slots }) => (
        <Box key={group.id}>
          <Typography variant="overline" sx={{ fontWeight: 700, letterSpacing: '0.08em', color: 'text.secondary' }}>{group.name}</Typography>
          <Card variant="outlined">
            {slots.map((slot, index) => {
              const summary = summarizeSlot(states, slot.id);
              const def = summary.inUse ? getDef(summary.inUse.id) : undefined;
              return (
                <Stack key={slot.id} direction={{ xs: 'column', sm: 'row' }} spacing={1.5}
                  sx={{ px: 1.75, py: 1.25, alignItems: { sm: 'center' }, borderTop: index ? 1 : 0, borderColor: 'divider' }}>
                  <Box sx={{ width: { sm: 200 }, flexShrink: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>{slot.name}</Typography>
                    <Typography variant="caption" color="text.secondary">{summary.active} active</Typography>
                  </Box>
                  <Stack direction="row" spacing={1} sx={{ flexGrow: 1, alignItems: 'center', minWidth: 0 }}>
                    {def ? <BrandIcon def={def} size={28} /> : summary.status === 'default-off' ? <WarningAmber color="warning" /> : <ErrorOutline color="disabled" />}
                    <SlotStatusText summary={summary} />
                  </Stack>
                  <Button size="small" onClick={() => onOpen(group.id, slot.id)} aria-label={`Open ${slot.name}`}>Open</Button>
                </Stack>
              );
            })}
          </Card>
        </Box>
      ))}
    </Stack>
  );
}
