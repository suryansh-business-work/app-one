/**
 * The filters of the leads dashboard and funnel (Duncit `forms/lead-funnel-filters`): From, To (To not before From),
 * source (with "Any source"), city, assignee (with "Anyone") and, on the dashboard, priority. Apply sends only the
 * filters that are set.
 */
import { StaffPicker, usePortal } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState } from 'react';
import { filterErrors, type LeadFilters } from './api.ts';

export function useFieldOptions(field: string): Array<{ value: string; label: string }> {
  const { definition } = usePortal();
  return (definition.modules.find((m) => m.id === 'leads')?.fields.find((f) => f.key === field)?.options ?? []).map((o) => ({ value: o.value, label: o.label }));
}

export function FilterBar({ value, onApply, priority }: Readonly<{ value: LeadFilters; onApply: (f: LeadFilters) => void; priority?: boolean }>) {
  const [draft, setDraft] = useState<LeadFilters>(value);
  const sources = useFieldOptions('leadSource');
  const priorities = useFieldOptions('priority');
  const errors = filterErrors(draft);
  const set = (k: keyof LeadFilters, v: string) => setDraft((d) => ({ ...d, [k]: v }));
  const apply = () => {
    if (Object.keys(errors).length > 0) return;
    const clean: LeadFilters = {};
    for (const [k, v] of Object.entries(draft)) if (v) clean[k as keyof LeadFilters] = v.trim();
    if (value.type) clean.type = value.type;
    onApply(clean);
  };
  return (
    <form aria-label="Filters" onSubmit={(e) => { e.preventDefault(); apply(); }}>
    <Stack direction={{ xs: "column", md: "row" }} spacing={1} sx={{ alignItems: { md: "flex-start" } }}>
      <TextField size="small" type="date" label="From" value={draft.from ?? ''} onChange={(e) => set('from', e.target.value)} slotProps={{ inputLabel: { shrink: true } }} error={!!errors.from} helperText={errors.from} />
      <TextField size="small" type="date" label="To" value={draft.to ?? ''} onChange={(e) => set('to', e.target.value)} slotProps={{ inputLabel: { shrink: true } }} error={!!errors.to} helperText={errors.to} />
      <TextField select size="small" label="Source" value={draft.source ?? ''} onChange={(e) => set('source', e.target.value)} sx={{ minWidth: 150 }}>
        <MenuItem value="">Any source</MenuItem>
        {sources.map((s) => <MenuItem key={s.value} value={s.value}>{s.label}</MenuItem>)}
      </TextField>
      <TextField size="small" label="City" value={draft.city ?? ''} onChange={(e) => set('city', e.target.value)} />
      <StaffPicker label="Assignee" value={draft.assignee || null} onChange={(m) => set('assignee', m?.email ?? '')} />
      {priority && (
        <TextField select size="small" label="Priority" value={draft.priority ?? ''} onChange={(e) => set('priority', e.target.value)} sx={{ minWidth: 130 }}>
          <MenuItem value="">Any priority</MenuItem>
          {priorities.map((p) => <MenuItem key={p.value} value={p.value}>{p.label}</MenuItem>)}
        </TextField>
      )}
      <Button type="submit" variant="contained" disabled={Object.keys(errors).length > 0}>Apply</Button>
    </Stack>
    </form>
  );
}
