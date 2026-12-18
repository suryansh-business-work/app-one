import { Box, Card, CardActionArea, Checkbox, Chip, Stack, Typography } from '@mui/material';
import { catalogFor, envKeysFor, GROUPS } from '../../../server/catalog/index.ts';
import type { IntegrationState } from '../../../server/integrations.ts';
import { BrandIcon } from '../integrations/BrandIcon.tsx';
import type { WizardState } from './wizardState.ts';

type Props = Readonly<{ state: WizardState; update: (changes: Partial<WizardState>) => void; globalStates: IntegrationState[] }>;

/** Chooses which services the new app uses. Required ones stay selected; the app inherits global settings at first. */
export function StepIntegrations({ state, update, globalStates }: Props) {
  const defs = catalogFor('app');
  const toggle = (id: string, required: boolean) => {
    if (required) return;
    update({ integrations: state.integrations.includes(id) ? state.integrations.filter((x) => x !== id) : [...state.integrations, id] });
  };

  return (
    <Stack spacing={2.5}>
      <Typography variant="body2" color="text.secondary">
        The app starts with the global settings for each selected service, and the scaffold adds a typed config module for each. Customize per app and per environment later in the app’s Integrations tab.
      </Typography>
      {GROUPS.filter((group) => defs.some((def) => group.slots.some((slot) => slot.id === def.slot))).map((group) => (
        <Box key={group.id}>
          <Typography variant="overline" color="text.secondary">{group.name}</Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 1 }}>
            {defs.filter((def) => group.slots.some((slot) => slot.id === def.slot)).map((def) => {
              const required = !!def.requiredBy;
              const selected = required || state.integrations.includes(def.id);
              const global = globalStates.find((s) => s.id === def.id);
              const ready = global?.enabled && envKeysFor(def).some((env) => global.envs[env]?.configured);
              return (
                <Card key={def.id} sx={{ borderColor: selected ? 'primary.main' : 'divider' }}>
                  <CardActionArea onClick={() => toggle(def.id, required)} sx={{ p: 1.25 }} aria-pressed={selected}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Checkbox size="small" checked={selected} disabled={required} tabIndex={-1} sx={{ p: 0.25 }} slotProps={{ input: { 'aria-label': def.name } }} />
                      <BrandIcon def={def} size={28} />
                      <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{def.name}</Typography>
                        <Stack direction="row" spacing={0.5}>
                          {required && <Chip size="small" label="Required" sx={{ height: 18, fontSize: 10 }} />}
                          <Chip size="small" variant="outlined" color={ready ? 'success' : 'default'} label={ready ? 'Global ready' : 'Needs setup'} sx={{ height: 18, fontSize: 10 }} />
                        </Stack>
                      </Box>
                    </Stack>
                  </CardActionArea>
                </Card>
              );
            })}
          </Box>
        </Box>
      ))}
    </Stack>
  );
}
