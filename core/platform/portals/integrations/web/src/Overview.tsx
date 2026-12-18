import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import { Box, ButtonBase, Card, Stack, Typography } from '@mui/material';
import { ProviderIcon } from './ProviderIcon.tsx';
import { slotState } from './SlotPanel.tsx';
import type { Connection, Group, Provider, Slot } from './types.ts';

type Props = Readonly<{
  groups: Group[];
  slots: Map<string, Slot>;
  providers: Map<string, Provider>;
  connections: Connection[];
  onOpen: (group: string, slot: string) => void;
}>;

/** Every slot and what fills it: one line each, so a gap or a broken default stands out. */
export function Overview({ groups, slots, providers, connections, onOpen }: Props) {
  const ready = groups.flatMap((g) => g.slots).filter((s) => connections.some((c) => c.slot === s && c.inUse)).length;
  const total = groups.reduce((n, g) => n + g.slots.length, 0);
  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="h3" component="h2">
          In use
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {ready} of {total} set up. Portals use these unless a connection is kept for them; pick a line to change it.
        </Typography>
      </Box>
      {groups.map((g) => (
        <Box key={g.id}>
          <Typography variant="overline" color="text.secondary">
            {g.name}
          </Typography>
          <Card variant="outlined">
            {g.slots.map((id) => {
              const inSlot = connections.filter((c) => c.slot === id);
              const used = inSlot.find((c) => c.inUse);
              const state = slotState(inSlot);
              return (
                <ButtonBase
                  key={id}
                  onClick={() => onOpen(g.id, id)}
                  sx={{ display: 'flex', width: '100%', justifyContent: 'flex-start', textAlign: 'left', gap: 1.25, px: 1.5, py: 1, '& + &': { borderTop: 1, borderColor: 'divider' }, '&:hover': { bgcolor: 'action.hover' } }}
                >
                  {used ? <CheckCircleIcon color="success" fontSize="small" /> : <RadioButtonUncheckedIcon color="disabled" fontSize="small" />}
                  <Typography variant="subtitle2" sx={{ width: { xs: 110, sm: 160 }, flexShrink: 0 }}>
                    {slots.get(id)!.name}
                  </Typography>
                  {used && <ProviderIcon provider={providers.get(used.provider)!} size={22} />}
                  <Typography variant="body2" color={used ? 'text.primary' : 'text.secondary'} noWrap sx={{ minWidth: 0 }}>
                    {used ? `${used.name} · ${providers.get(used.provider)!.name}` : state.text}
                  </Typography>
                </ButtonBase>
              );
            })}
          </Card>
        </Box>
      ))}
    </Stack>
  );
}
