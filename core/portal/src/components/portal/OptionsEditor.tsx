import Add from '@mui/icons-material/Add';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import Close from '@mui/icons-material/Close';
import { Button, IconButton, Stack, TextField, Typography } from '@mui/material';
import { useState } from 'react';
import { optionValue } from '../../../server/portals/defs/options.ts';
import type { FieldOption } from '../../../server/portals/types.ts';
import { monoFont } from '../../theme.ts';

type Props = Readonly<{ options: FieldOption[]; onChange: (options: FieldOption[]) => void; error?: string }>;

/**
 * Edits choice options. Labels can change freely; a stored value never changes, so existing records keep their choice.
 * New options get a value from their label. Order is the order of board columns and chart bars.
 */
export function OptionsEditor({ options, onChange, error }: Props) {
  const [label, setLabel] = useState('');
  const move = (index: number, by: number) => {
    const next = [...options];
    const [item] = next.splice(index, 1);
    if (item) next.splice(index + by, 0, item);
    onChange(next);
  };
  const add = () => {
    const value = optionValue(label);
    if (!value || options.some((option) => option.value === value)) return;
    onChange([...options, { value, label: label.trim() }]);
    setLabel('');
  };

  return (
    <Stack spacing={0.75}>
      <Typography variant="subtitle2">Options</Typography>
      {options.map((option, index) => (
        <Stack key={option.value} direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          <TextField value={option.label} onChange={(event) => onChange(options.map((o, i) => (i === index ? { ...o, label: event.target.value } : o)))} sx={{ flexGrow: 1 }}
            slotProps={{ htmlInput: { 'aria-label': `Label for ${option.value}` } }} />
          <Typography variant="caption" color="text.secondary" sx={{ fontFamily: monoFont, width: 110, overflow: 'hidden', textOverflow: 'ellipsis' }}>{option.value}</Typography>
          <IconButton aria-label={`Move ${option.label} up`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUpward fontSize="small" /></IconButton>
          <IconButton aria-label={`Move ${option.label} down`} disabled={index === options.length - 1} onClick={() => move(index, 1)}><ArrowDownward fontSize="small" /></IconButton>
          <IconButton aria-label={`Remove ${option.label}`} disabled={options.length === 1} onClick={() => onChange(options.filter((_, i) => i !== index))}><Close fontSize="small" /></IconButton>
        </Stack>
      ))}
      <Stack direction="row" spacing={1}>
        <TextField placeholder="New option" value={label} onChange={(event) => setLabel(event.target.value)} sx={{ flexGrow: 1 }}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); add(); } }} slotProps={{ htmlInput: { 'aria-label': 'New option label' } }} />
        <Button variant="outlined" startIcon={<Add />} onClick={add} disabled={!optionValue(label)}>Add</Button>
      </Stack>
      {error && <Typography variant="caption" color="error">{error}</Typography>}
      <Typography variant="caption" color="text.secondary">Removing an option keeps it on existing records; they show the stored value until you change them.</Typography>
    </Stack>
  );
}
