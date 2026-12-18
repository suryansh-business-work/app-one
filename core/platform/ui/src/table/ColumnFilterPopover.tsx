import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Popover from '@mui/material/Popover';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useId, useState, type FormEvent } from 'react';
import { t } from '../i18n/texts.ts';
import { columnType, isFilterComplete, type ColumnFilter, type DataColumn, type FilterOp } from './model.ts';

type Props<T> = Readonly<{
  column: DataColumn<T>;
  anchor: HTMLElement | null;
  filter: ColumnFilter | undefined;
  onApply: (filter: ColumnFilter | null) => void;
  onClose: () => void;
}>;

type Draft = { op: FilterOp; value: string; values: string[] };

function draftOf<T>(column: DataColumn<T>, filter: ColumnFilter | undefined): Draft {
  const type = columnType(column);
  const date = type === 'date' || type === 'datetime';
  // A date filter of one end (from or to) edits as a range with the other end empty.
  if (filter && date && filter.op !== 'between') {
    const value = filter.value!;
    return { op: 'between', value: '', values: filter.op === 'lte' ? ['', value] : [value, ''] };
  }
  if (filter) return { op: filter.op, value: filter.value ?? '', values: filter.values ?? [] };
  if (type === 'enum') return { op: 'in', value: '', values: [] };
  if (type === 'boolean') return { op: 'is_true', value: '', values: [] };
  if (type === 'number' || date) return { op: 'between', value: '', values: ['', ''] };
  return { op: 'contains', value: '', values: [] };
}

/** The filter control of one column, by its type: text, number range, date range, yes/no or a list of options. */
export function ColumnFilterPopover<T>({ column, anchor, filter, onApply, onClose }: Props<T>) {
  const type = columnType(column);
  const [draft, setDraft] = useState<Draft>(() => draftOf(column, filter));
  const id = useId();
  const date = type === 'date' || type === 'datetime';
  const options = column.options ?? [];

  const apply = (event: FormEvent) => {
    event.preventDefault();
    let next: ColumnFilter;
    if (draft.op === 'in') next = { field: column.field, op: 'in', values: draft.values };
    else if (draft.op === 'between') {
      const [min = '', max = ''] = draft.values;
      next = min && max ? { field: column.field, op: 'between', values: [min, max] }
        : min ? { field: column.field, op: 'gte', value: min }
          : { field: column.field, op: 'lte', value: max };
    } else if (draft.op === 'is_true' || draft.op === 'is_false') next = { field: column.field, op: draft.op };
    else next = { field: column.field, op: draft.op, value: draft.value.trim() };
    onApply(isFilterComplete(next) ? next : null);
  };

  const range = (index: 0 | 1, label: string) => (
    <TextField
      label={label}
      type={date ? 'date' : 'number'}
      value={draft.values[index] ?? ''}
      onChange={(e) => {
        const values = [...draft.values];
        values[index] = e.target.value;
        setDraft({ ...draft, values });
      }}
      slotProps={{ inputLabel: { shrink: true }, htmlInput: date ? {} : { step: 'any' } }}
      fullWidth
    />
  );

  return (
    <Popover open={anchor !== null} anchorEl={anchor} onClose={onClose} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }} slotProps={{ paper: { sx: { width: 280, p: 1.5 } } }}>
      <form onSubmit={apply} aria-labelledby={`${id}-title`}>
        <Typography id={`${id}-title`} variant="subtitle2" sx={{ mb: 1 }}>{t('Filter by {{column}}', { column: column.header.toLowerCase() })}</Typography>
        <Stack spacing={1.25}>
          {type === 'text' && (
            <>
              <TextField select label={t('Condition')} value={draft.op} onChange={(e) => setDraft({ ...draft, op: e.target.value as FilterOp })} fullWidth>
                <MenuItem value="contains">{t('Contains')}</MenuItem>
                <MenuItem value="eq">{t('Is exactly')}</MenuItem>
                <MenuItem value="ne">{t('Is not')}</MenuItem>
              </TextField>
              <TextField label={t('Value')} value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} autoFocus fullWidth />
            </>
          )}
          {type === 'number' && (
            <>
              <TextField select label={t('Condition')} value={draft.op} onChange={(e) => setDraft({ ...draft, op: e.target.value as FilterOp })} fullWidth>
                <MenuItem value="between">{t('Between')}</MenuItem>
                <MenuItem value="eq">{t('Equals')}</MenuItem>
                <MenuItem value="gte">{t('At least')}</MenuItem>
                <MenuItem value="lte">{t('At most')}</MenuItem>
              </TextField>
              {draft.op === 'between'
                ? <Stack direction="row" spacing={1}>{range(0, t('Min'))}{range(1, t('Max'))}</Stack>
                : <TextField label={t('Value')} type="number" value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} slotProps={{ htmlInput: { step: 'any' } }} autoFocus fullWidth />}
            </>
          )}
          {date && <Stack direction="row" spacing={1}>{range(0, t('From'))}{range(1, t('To'))}</Stack>}
          {type === 'boolean' && (
            <RadioGroup aria-label={column.header} value={draft.op} onChange={(e) => setDraft({ ...draft, op: e.target.value as FilterOp })}>
              <FormControlLabel value="is_true" control={<Radio />} label={t('Yes')} />
              <FormControlLabel value="is_false" control={<Radio />} label={t('No')} />
            </RadioGroup>
          )}
          {type === 'enum' && (
            <Box role="group" aria-label={column.header} sx={{ maxHeight: 240, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
              {options.map((option) => (
                <FormControlLabel
                  key={option.value}
                  label={option.label}
                  control={(
                    <Checkbox
                      checked={draft.values.includes(option.value)}
                      onChange={(e) => setDraft({ ...draft, values: e.target.checked ? [...draft.values, option.value] : draft.values.filter((v) => v !== option.value) })}
                    />
                  )}
                />
              ))}
              {options.length === 0 && <Typography variant="body2" color="text.secondary">{t('No values to pick.')}</Typography>}
            </Box>
          )}
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
            {filter && <Button color="inherit" onClick={() => onApply(null)}>{t('Clear')}</Button>}
            <Button type="submit" variant="contained" color="inherit">{t('Apply')}</Button>
          </Stack>
        </Stack>
      </form>
    </Popover>
  );
}
