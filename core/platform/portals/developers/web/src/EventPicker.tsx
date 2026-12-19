/** Chooses the events a webhook gets: a portal, then all of a module or single events of it. What is picked shows as chips. */
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { EventModule, EventPortal } from './api.ts';
import { toggled } from './common.tsx';

/** "CRM: everything in Deals" for `crm.deals.*`, the event's own words for a single one, and the name itself when it is not in the list. */
export function eventLabel(portals: EventPortal[], type: string): string {
  for (const p of portals) {
    for (const m of p.modules) {
      if (m.all === type) return `${p.name}: everything in ${m.name}`;
      const one = m.events.find((e) => e.type === type);
      if (one) return `${p.name}: ${one.label}`;
    }
  }
  return type;
}

function ModuleEvents({ module, picked, onChange }: Readonly<{ module: EventModule; picked: string[]; onChange: (events: string[]) => void }>) {
  const whole = picked.includes(module.all);
  const own = module.events.map((e) => e.type);
  const pickAll = () => onChange(whole ? picked.filter((e) => e !== module.all) : [...picked.filter((e) => !own.includes(e)), module.all]);
  return (
    <Box component="fieldset" sx={{ border: 0, p: 0, m: 0 }}>
      <FormLabel component="legend" sx={{ fontWeight: 600 }}>{module.name}</FormLabel>
      <Stack direction="row" sx={{ flexWrap: 'wrap' }}>
        <FormControlLabel control={<Checkbox size="small" checked={whole} onChange={pickAll} />} label={`Everything in ${module.name}`} />
        {module.events.map((e) => (
          <FormControlLabel key={e.type} control={<Checkbox size="small" disabled={whole} checked={whole || picked.includes(e.type)} onChange={() => onChange(toggled(picked, e.type))} />} label={e.label} />
        ))}
      </Stack>
    </Box>
  );
}

type Props = Readonly<{ portals: EventPortal[]; picked: string[]; onChange: (events: string[]) => void; error?: string }>;

export function EventPicker({ portals, picked, onChange, error }: Props) {
  const [portal, setPortal] = useState(() => (picked[0] ?? '').split('.')[0]);
  const open = portals.find((p) => p.id === portal) ?? portals[0];
  if (!open) return <Typography variant="body2" color="text.secondary">The portals have not told their events yet. Try again in a minute.</Typography>;
  return (
    <Stack spacing={1.5}>
      {picked.length > 0 ? (
        <Stack direction="row" role="group" aria-label="Chosen events" sx={{ gap: 0.75, flexWrap: 'wrap' }}>
          {picked.map((e) => <Chip key={e} size="small" label={eventLabel(portals, e)} onDelete={() => onChange(picked.filter((x) => x !== e))} />)}
        </Stack>
      ) : <Typography variant="body2" color="text.secondary">No events chosen yet.</Typography>}
      {error && <FormHelperText error>{error}</FormHelperText>}
      <TextField select size="small" label="Events of" value={open.id} onChange={(e) => setPortal(e.target.value)} fullWidth>
        {portals.map((p) => <MenuItem key={p.id} value={p.id}>{p.name}</MenuItem>)}
      </TextField>
      {open.modules.map((m) => <ModuleEvents key={m.id} module={m} picked={picked} onChange={onChange} />)}
    </Stack>
  );
}
