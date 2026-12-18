import Add from '@mui/icons-material/Add';
import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState } from 'react';
import { numberText } from '../i18n/formats.ts';
import { t } from '../i18n/texts.ts';
import { asError } from '../engine/org.ts';
import { useDebounced } from '../hooks.ts';
import {
  canAddGroup, canAddRule, cleanFilter, emptyFilter, FILTER_LIMITS, newRule, operatorDef, operatorsFor,
  type FilterFieldDef, type FilterGroup, type FilterRule, type FilterTree,
} from './filterModel.ts';

type DraftRule = FilterRule & { id: string };
type DraftGroup = { id: string; match: 'ALL' | 'ANY'; rules: DraftRule[] };
type Draft = { root: DraftGroup; groups: DraftGroup[] };

let lastId = 0;
const nextId = () => { lastId += 1; return `filter-${lastId}`; };
const toDraftGroup = (g: FilterGroup): DraftGroup => ({ id: nextId(), match: g.match, rules: g.rules.map((r) => ({ ...r, id: nextId() })) });
function toDraft(tree: FilterTree | null, fields: readonly FilterFieldDef[]): Draft {
  if (!tree || (tree.rules.length === 0 && tree.groups.length === 0)) {
    return { root: { id: nextId(), match: 'ALL', rules: fields[0] ? [{ ...newRule(fields[0]), id: nextId() }] : [] }, groups: [] };
  }
  return { root: toDraftGroup(tree), groups: tree.groups.map(toDraftGroup) };
}
const plain = (g: DraftGroup): FilterGroup => ({ match: g.match, rules: g.rules.map(({ id: _id, ...rule }) => rule) });
const fromDraft = (d: Draft): FilterTree => ({ ...plain(d.root), groups: d.groups.map(plain) });

/**
 * How many rows a filter matches, counted 500 ms after the person stops editing it: `count(filter)` is the server
 * call (null filter = no finished rule yet, count is null).
 */
export function useLiveCount(filter: FilterTree | null, fields: readonly FilterFieldDef[], count: (filter: FilterTree, signal: AbortSignal) => Promise<number>, debounceMs = 500) {
  const now = JSON.stringify(cleanFilter(filter, fields));
  const settled = useDebounced(now, debounceMs);
  const [result, setResult] = useState<{ key: string; count: number | null; error: Error | null }>({ key: '', count: null, error: null });
  const counter = useRef(count);
  counter.current = count;

  useEffect(() => {
    const clean = JSON.parse(settled) as FilterTree | null;
    if (!clean) { setResult({ key: settled, count: null, error: null }); return undefined; }
    const controller = new AbortController();
    counter.current(clean, controller.signal)
      .then((n) => setResult({ key: settled, count: n, error: null }))
      .catch((err: unknown) => { if (!controller.signal.aborted) setResult({ key: settled, count: null, error: asError(err) }); });
    return () => controller.abort();
  }, [settled]);

  return { count: result.key === now ? result.count : null, counting: now !== settled || result.key !== settled, error: result.error };
}

type RuleProps = Readonly<{ rule: DraftRule; fields: readonly FilterFieldDef[]; onChange: (rule: DraftRule) => void; onRemove: () => void; disabled?: boolean }>;

function RuleValue({ rule, field, onChange, disabled }: Readonly<{ rule: DraftRule; field: FilterFieldDef; onChange: (rule: DraftRule) => void; disabled?: boolean }>) {
  const def = operatorDef(field.kind, rule.op);
  const type = field.kind === 'date' ? 'date' : field.kind === 'number' ? 'number' : 'text';
  const common = { size: 'small' as const, disabled, sx: { flex: 1, minWidth: 140 } };
  switch (def?.input) {
    case 'none': return null;
    case 'days':
      return <TextField {...common} label={t('Days')} type="number" value={rule.value ?? ''} onChange={(e) => onChange({ ...rule, value: e.target.value })} slotProps={{ htmlInput: { min: 1, max: 3650 } }} />;
    case 'range': {
      const [min = '', max = ''] = rule.values ?? [];
      return (
        <Stack direction="row" spacing={1} sx={{ flex: 1, minWidth: 0 }}>
          <TextField {...common} label={t('From')} type={type} value={min} onChange={(e) => onChange({ ...rule, values: [e.target.value, max] })} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField {...common} label={t('To')} type={type} value={max} onChange={(e) => onChange({ ...rule, values: [min, e.target.value] })} slotProps={{ inputLabel: { shrink: true } }} />
        </Stack>
      );
    }
    case 'many': {
      const options = field.options ?? [];
      const labelOf = (v: string) => options.find((o) => o.value === v)?.label ?? v;
      return (
        <Autocomplete<string, true, false, boolean>
          multiple
          freeSolo={options.length === 0}
          options={options.map((o) => o.value)}
          getOptionLabel={labelOf}
          value={rule.values ?? []}
          onChange={(_, next) => onChange({ ...rule, values: next.slice(0, FILTER_LIMITS.values) })}
          disabled={disabled}
          size="small"
          sx={{ flex: 1, minWidth: 180 }}
          renderValue={(values, getItemProps) => values.map((v, index) => {
            const { key, ...props } = getItemProps({ index });
            return <Chip key={key} label={labelOf(v)} size="small" {...props} />;
          })}
          renderInput={(params) => <TextField {...params} label={t('Values')} placeholder={options.length ? t('Pick') : t('Type and press Enter')} />}
        />
      );
    }
    default:
      return <TextField {...common} label={t('Value')} type={type} value={rule.value ?? ''} onChange={(e) => onChange({ ...rule, value: e.target.value })} slotProps={{ inputLabel: { shrink: type === 'date' ? true : undefined } }} />;
  }
}

function RuleRow({ rule, fields, onChange, onRemove, disabled }: RuleProps) {
  const field = fields.find((f) => f.key === rule.field) ?? fields[0];
  if (!field) return null;
  const ops = operatorsFor(field.kind);
  const current = operatorDef(field.kind, rule.op);
  const shown = current && !ops.some((o) => o.op === current.op) ? [...ops, current] : ops;
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'flex-start' } }} role="group" aria-label={t('Rule on {{field}}', { field: field.label })}>
      <TextField select size="small" label={t('Field')} value={field.key} disabled={disabled} onChange={(e) => onChange({ ...newRule(fields.find((f) => f.key === e.target.value)!), id: rule.id })} sx={{ width: { xs: '100%', sm: 200 }, flexShrink: 0 }}>
        {fields.map((f) => <MenuItem key={f.key} value={f.key}>{f.label}</MenuItem>)}
      </TextField>
      <TextField select size="small" label={t('Condition')} value={rule.op} disabled={disabled} sx={{ width: { xs: '100%', sm: 190 }, flexShrink: 0 }}
        onChange={(e) => {
          const op = e.target.value as FilterRule['op'];
          const same = operatorDef(field.kind, op)!.input === current?.input;
          onChange(same ? { ...rule, op } : { ...rule, op, value: null, values: null });
        }}
      >
        {shown.map((o) => <MenuItem key={o.op} value={o.op}>{t(o.label)}</MenuItem>)}
      </TextField>
      <RuleValue rule={rule} field={field} onChange={onChange} disabled={disabled} />
      <IconButton aria-label={t('Remove rule on {{field}}', { field: field.label })} onClick={onRemove} disabled={disabled} sx={{ alignSelf: { xs: 'flex-end', sm: 'center' } }}><DeleteOutline fontSize="small" /></IconButton>
    </Stack>
  );
}

function MatchToggle({ value, onChange, disabled, label }: Readonly<{ value: 'ALL' | 'ANY'; onChange: (v: 'ALL' | 'ANY') => void; disabled?: boolean; label: string }>) {
  return (
    <ToggleButtonGroup exclusive size="small" value={value} onChange={(_, v: 'ALL' | 'ANY' | null) => v && onChange(v)} aria-label={label} disabled={disabled}>
      <ToggleButton value="ALL">{t('All rules (AND)')}</ToggleButton>
      <ToggleButton value="ANY">{t('Any rule (OR)')}</ToggleButton>
    </ToggleButtonGroup>
  );
}

export type FilterBuilderProps = Readonly<{
  fields: readonly FilterFieldDef[];
  value: FilterTree | null;
  /** Every edit, as the whole tree (unfinished rules included; send `cleanFilter(tree, fields)`). */
  onChange: (tree: FilterTree) => void;
  /** Rows the filter matches now (`useLiveCount`), null while unknown. */
  count?: number | null;
  counting?: boolean;
  countError?: Error | null;
  /** "1,240 contacts match". */
  countLabel?: (count: number) => string;
  disabled?: boolean;
}>;

/**
 * Builds an advanced filter: rules (field, condition, value(s)) matched ALL or ANY, plus up to 5 groups with their own
 * ALL/ANY, at most 20 rules and 100 values per rule. Shows the live matching count.
 */
export function FilterBuilder({ fields, value, onChange, count, counting, countError, countLabel = (n) => t('{{count}} match', { count: numberText(n) }), disabled }: FilterBuilderProps) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(value, fields));
  const emitted = useRef<string>(JSON.stringify(value ?? null));

  // A filter set from outside (a saved list, an AI answer) replaces the draft.
  useEffect(() => {
    const incoming = JSON.stringify(value ?? null);
    if (incoming !== emitted.current) {
      emitted.current = incoming;
      setDraft(toDraft(value, fields));
    }
  }, [value, fields]);

  const update = (next: Draft) => {
    setDraft(next);
    const tree = fromDraft(next);
    emitted.current = JSON.stringify(tree);
    onChange(tree);
  };
  const tree = fromDraft(draft);
  const changeGroup = (id: string, change: (g: DraftGroup) => DraftGroup) => update({ root: draft.root.id === id ? change(draft.root) : draft.root, groups: draft.groups.map((g) => (g.id === id ? change(g) : g)) });
  const addRule = (id: string) => fields[0] && changeGroup(id, (g) => ({ ...g, rules: [...g.rules, { ...newRule(fields[0]!), id: nextId() }] }));

  const group = (g: DraftGroup, nested: boolean, index: number) => (
    <Stack spacing={1}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>{nested ? t('Group {{number}}', { number: index + 1 }) : t('Match')}</Typography>
        <MatchToggle value={g.match} onChange={(match) => changeGroup(g.id, (x) => ({ ...x, match }))} disabled={disabled} label={nested ? t('Group {{number}} matches', { number: index + 1 }) : t('Rules match')} />
        {nested && <IconButton aria-label={t('Remove group {{number}}', { number: index + 1 })} disabled={disabled} onClick={() => update({ ...draft, groups: draft.groups.filter((x) => x.id !== g.id) })}><DeleteOutline fontSize="small" /></IconButton>}
      </Stack>
      {g.rules.length === 0 && <Typography variant="body2" color="text.secondary">{t('No rules yet.')}</Typography>}
      {g.rules.map((rule) => (
        <RuleRow key={rule.id} rule={rule} fields={fields} disabled={disabled}
          onChange={(next) => changeGroup(g.id, (x) => ({ ...x, rules: x.rules.map((r) => (r.id === rule.id ? next as DraftRule : r)) }))}
          onRemove={() => changeGroup(g.id, (x) => ({ ...x, rules: x.rules.filter((r) => r.id !== rule.id) }))}
        />
      ))}
      <Box><Button size="small" color="inherit" startIcon={<Add fontSize="small" />} disabled={disabled || !canAddRule(tree)} onClick={() => addRule(g.id)}>{t('Add rule')}</Button></Box>
    </Stack>
  );

  return (
    <Stack spacing={1.5}>
      <Paper variant="outlined" sx={{ p: 1.25 }}>{group(draft.root, false, 0)}</Paper>
      {draft.groups.map((g, i) => <Paper key={g.id} variant="outlined" sx={{ p: 1.25, ml: { sm: 2 }, borderStyle: 'dashed' }}>{group(g, true, i)}</Paper>)}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Button size="small" color="inherit" variant="outlined" startIcon={<Add fontSize="small" />} disabled={disabled || !canAddGroup(tree)} onClick={() => fields[0] && update({ ...draft, groups: [...draft.groups, { id: nextId(), match: 'ANY', rules: [{ ...newRule(fields[0]), id: nextId() }] }] })}>{t('Add group')}</Button>
        <Button size="small" color="inherit" disabled={disabled} onClick={() => update(toDraft(emptyFilter(), fields))}>{t('Clear')}</Button>
        <Box sx={{ flexGrow: 1 }} />
        <Box aria-live="polite" sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          {counting && <CircularProgress size={14} aria-label={t('Counting')} />}
          {countError ? <Typography variant="body2" color="error">{t('Could not count: {{message}}', { message: countError.message })}</Typography>
            : count !== null && count !== undefined && !counting && <Typography variant="body2" sx={{ fontWeight: 600 }}>{countLabel(count)}</Typography>}
        </Box>
      </Stack>
      {!canAddRule(tree) && <Typography variant="caption" color="text.secondary">{t('At most {{rules}} rules and {{groups}} groups.', { rules: FILTER_LIMITS.rules, groups: FILTER_LIMITS.groups })}</Typography>}
    </Stack>
  );
}
