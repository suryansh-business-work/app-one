import Add from '@mui/icons-material/Add';
import ArrowDownward from '@mui/icons-material/ArrowDownward';
import ArrowUpward from '@mui/icons-material/ArrowUpward';
import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useRef, type ReactNode } from 'react';
import { t } from '../i18n/texts.ts';

/** The errors of row `index` under `prefix`, keyed by the row's own field (`contacts.1.email` → `email`). */
export function rowErrorsOf(errors: Readonly<Record<string, string>>, prefix: string, index: number): Record<string, string> {
  const head = `${prefix}.${index}.`;
  const out: Record<string, string> = {};
  for (const [key, message] of Object.entries(errors)) if (key.startsWith(head)) out[key.slice(head.length)] = message;
  return out;
}

/**
 * Checks every row with `check(row, index)` (a map of field → message) and returns the errors keyed
 * `<prefix>.<index>.<field>`, the shape `SectionedForm` and `RepeatingRows` read.
 */
export function validateRows<T>(rows: readonly T[], prefix: string, check: (row: T, index: number) => Record<string, string | null | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  rows.forEach((row, index) => {
    for (const [field, message] of Object.entries(check(row, index))) if (message) out[`${prefix}.${index}.${field}`] = message;
  });
  return out;
}

/**
 * Errors for values that repeat across rows (the same phone twice in one lead): every row after the first with the
 * same normalised value gets `message`. Blank values are ignored.
 */
export function duplicateRowErrors<T>(rows: readonly T[], prefix: string, field: string, normalise: (row: T) => string, message: string): Record<string, string> {
  const seen = new Set<string>();
  const out: Record<string, string> = {};
  rows.forEach((row, index) => {
    const key = normalise(row);
    if (!key) return;
    if (seen.has(key)) out[`${prefix}.${index}.${field}`] = message;
    seen.add(key);
  });
  return out;
}

export type RowHelpers<T> = {
  index: number;
  /** This row's errors by its own field name. */
  errors: Record<string, string>;
  /** Replaces this row. */
  update: (row: T) => void;
  /** Changes one field of this row. */
  set: <K extends keyof T>(key: K, value: T[K]) => void;
  /** `<prefix>.<index>.<field>`: give inputs this `name` so the error summary can focus them. */
  nameOf: (field: string) => string;
};

export type RepeatingRowsProps<T extends object> = Readonly<{
  /** The group's label ("Contacts"); also the accessible name of the list. */
  label: string;
  rows: readonly T[];
  onChange: (rows: T[]) => void;
  /** A blank row for "Add". */
  newRow: () => T;
  renderRow: (row: T, helpers: RowHelpers<T>) => ReactNode;
  /** Error keys start with this (`contacts`). */
  prefix: string;
  errors?: Readonly<Record<string, string>>;
  /** Each row's heading (default "<label> 1"…). */
  rowTitle?: (row: T, index: number) => string;
  addLabel?: string;
  /** Fewest rows (the remove button hides at this count; default 0). */
  min?: number;
  /** May this row go? (default: every row) */
  canRemove?: (row: T) => boolean;
  /** Most rows (Add disables; default 20). */
  max?: number;
  /** Up/down buttons. */
  reorderable?: boolean;
  /** Error that concerns the whole list ("Add at least one contact"). */
  error?: string;
  disabled?: boolean;
}>;

/**
 * An editable list of rows (contacts, social links, services): each row a card with its title, its fields (from
 * `renderRow`) and its own errors; Add up to `max`, Remove down to `min`, optional move up/down. Rows keep their
 * identity (and focus) when another row is removed.
 */
export function RepeatingRows<T extends object>({ label, rows, onChange, newRow, renderRow, prefix, errors = {}, rowTitle, addLabel = t('Add another'), min = 0, canRemove, max = 20, reorderable, error, disabled }: RepeatingRowsProps<T>) {
  const ids = useRef(new WeakMap<object, string>());
  const counter = useRef(0);
  const keyOf = (row: T) => {
    let key = ids.current.get(row);
    if (!key) {
      counter.current += 1;
      key = `row-${counter.current}`;
      ids.current.set(row, key);
    }
    return key;
  };

  const replace = (index: number, next: T) => {
    ids.current.set(next, keyOf(rows[index]!));
    onChange(rows.map((row, i) => (i === index ? next : row)));
  };
  const move = (index: number, by: -1 | 1) => {
    const target = index + by;
    const next = [...rows];
    [next[index], next[target]] = [next[target]!, next[index]!];
    onChange(next);
  };

  return (
    <Stack spacing={1} role="group" aria-label={label}>
      {rows.map((row, index) => {
        const title = rowTitle?.(row, index) ?? `${label} ${index + 1}`;
        const rowErrors = rowErrorsOf(errors, prefix, index);
        const helpers: RowHelpers<T> = {
          index,
          errors: rowErrors,
          update: (next) => replace(index, next),
          set: (key, value) => replace(index, { ...row, [key]: value }),
          nameOf: (field) => `${prefix}.${index}.${field}`,
        };
        return (
          <Paper key={keyOf(row)} variant="outlined" sx={{ p: 1.25, borderColor: Object.keys(rowErrors).length ? 'error.main' : 'divider' }} role="group" aria-label={title}>
            <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', mb: 1 }}>
              <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>{title}</Typography>
              {reorderable && (
                <>
                  <Tooltip title={t('Move up')} describeChild><span><IconButton aria-label={t('Move {{title}} up', { title })} disabled={disabled || index === 0} onClick={() => move(index, -1)}><ArrowUpward fontSize="small" /></IconButton></span></Tooltip>
                  <Tooltip title={t('Move down')} describeChild><span><IconButton aria-label={t('Move {{title}} down', { title })} disabled={disabled || index === rows.length - 1} onClick={() => move(index, 1)}><ArrowDownward fontSize="small" /></IconButton></span></Tooltip>
                </>
              )}
              {rows.length > min && (canRemove?.(row) ?? true) && (
                <Tooltip title={t('Remove')}>
                  <IconButton aria-label={t('Remove {{title}}', { title })} disabled={disabled} onClick={() => onChange(rows.filter((_, i) => i !== index))}><DeleteOutline fontSize="small" /></IconButton>
                </Tooltip>
              )}
            </Stack>
            {renderRow(row, helpers)}
          </Paper>
        );
      })}
      {error && <Typography variant="caption" color="error" role="alert">{error}</Typography>}
      <Box>
        <Button color="inherit" variant="outlined" startIcon={<Add fontSize="small" />} disabled={disabled || rows.length >= max} onClick={() => onChange([...rows, newRow()])}>
          {addLabel}
        </Button>
        {rows.length >= max && <Typography variant="caption" color="text.secondary" sx={{ ml: 1 }}>{t('At most {{max}}.', { max })}</Typography>}
      </Box>
    </Stack>
  );
}
