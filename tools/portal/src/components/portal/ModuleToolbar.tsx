import Add from '@mui/icons-material/Add';
import Search from '@mui/icons-material/Search';
import TableRows from '@mui/icons-material/TableRowsOutlined';
import ViewKanban from '@mui/icons-material/ViewKanbanOutlined';
import { Box, Button, Chip, InputAdornment, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Tooltip } from '@mui/material';
import type { ModuleDef } from '../../../server/portals/types.ts';

export type ModuleView = 'table' | 'board';
type Props = Readonly<{
  module: ModuleDef; query: string; onQuery: (value: string) => void;
  filters: Record<string, string>; onFilter: (key: string, value: string) => void;
  deleted: boolean; onDeleted: (value: boolean) => void;
  view: ModuleView; onView: (view: ModuleView) => void; onCreate: () => void;
}>;

/** Search, one filter per filterable field, the deleted switch, table/board views and "New". */
export function ModuleToolbar({ module, query, onQuery, filters, onFilter, deleted, onDeleted, view, onView, onCreate }: Props) {
  const filterFields = module.fields.filter((field) => field.filter && (field.type === 'select' || field.type === 'multiselect' || field.type === 'boolean'));
  return (
    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'center' }}>
      <TextField
        placeholder={`Search ${module.name.toLowerCase()}`} value={query} onChange={(event) => onQuery(event.target.value)} sx={{ minWidth: 220 }}
        slotProps={{ htmlInput: { 'aria-label': `Search ${module.name}` }, input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }}
      />
      {filterFields.map((field) => (
        <TextField key={field.key} select label={field.label} value={filters[field.key] ?? ''} onChange={(event) => onFilter(field.key, event.target.value)} sx={{ minWidth: 140 }}>
          <MenuItem value="">All</MenuItem>
          {field.type === 'boolean'
            ? [<MenuItem key="true" value="true">Yes</MenuItem>, <MenuItem key="false" value="false">No</MenuItem>]
            : (field.options ?? []).map((option) => <MenuItem key={option.value} value={option.value}>{option.label}</MenuItem>)}
        </TextField>
      ))}
      <Chip label="Deleted" variant={deleted ? 'filled' : 'outlined'} color={deleted ? 'warning' : 'default'} onClick={() => onDeleted(!deleted)} aria-pressed={deleted} />
      <Box sx={{ flexGrow: 1 }} />
      {module.boardField && (
        <ToggleButtonGroup exclusive size="small" value={view} onChange={(_, value: ModuleView | null) => value && onView(value)} aria-label="View">
          <ToggleButton value="table" aria-label="Table view"><Tooltip title="Table"><TableRows fontSize="small" /></Tooltip></ToggleButton>
          <ToggleButton value="board" aria-label="Board view"><Tooltip title="Board"><ViewKanban fontSize="small" /></Tooltip></ToggleButton>
        </ToggleButtonGroup>
      )}
      <Button variant="contained" startIcon={<Add />} onClick={onCreate} disabled={deleted}>New {module.singular.toLowerCase()}</Button>
    </Stack>
  );
}
