import Add from '@mui/icons-material/Add';
import Close from '@mui/icons-material/Close';
import DataObject from '@mui/icons-material/DataObject';
import Button from '@mui/material/Button';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import ListSubheader from '@mui/material/ListSubheader';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useId, useRef, useState, type ReactNode } from 'react';
import type { Catalog, KindField, Rule, Step } from './api.ts';
import { fieldsOf, kindOf, settingOf } from './graph.ts';
import { hidden, rowKeys, type Offer } from './offers.ts';

const asText = (v: unknown): string => (v === undefined || v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v));

type TextProps = Readonly<{
  label: string; value: unknown; onChange: (v: string) => void; offers?: readonly Offer[]; multiline?: boolean; help?: ReactNode;
  required?: boolean; disabled?: boolean; suggestions?: readonly string[];
}>;

/** A text that may hold values of the run: the button puts one in where the cursor is. */
export function ValueField({ label, value, onChange, offers = [], multiline, help, required, disabled, suggestions }: TextProps) {
  const input = useRef<HTMLInputElement>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const list = useId();
  const text = asText(value);
  const insert = (ref: string) => {
    const { selectionStart: from, selectionEnd: to } = input.current!;
    onChange(`${text.slice(0, from!)}{{${ref}}}${text.slice(to!)}`);
    setAnchor(null);
  };
  const items = offers.flatMap((o, i) => [
    ...(i === 0 || offers[i - 1].group !== o.group ? [<ListSubheader key={`g-${o.group}`} disableSticky sx={{ lineHeight: '28px' }}>{o.group}</ListSubheader>] : []),
    <MenuItem key={o.ref} dense onClick={() => insert(o.ref)}>{o.label}</MenuItem>,
  ]);
  return (
    <>
      <TextField
        label={label}
        value={text}
        onChange={(e) => onChange(e.target.value)}
        helperText={help}
        required={required}
        disabled={disabled}
        multiline={multiline}
        minRows={multiline ? 3 : undefined}
        maxRows={multiline ? 12 : undefined}
        size="small"
        fullWidth
        inputRef={input}
        slotProps={{
          htmlInput: { 'aria-label': label, list: suggestions?.length ? list : undefined },
          input: offers.length && !disabled ? {
            endAdornment: (
              <InputAdornment position="end">
                <IconButton size="small" edge="end" aria-label={`Insert a value into ${label}`} onClick={(e) => setAnchor(e.currentTarget)}><DataObject fontSize="small" /></IconButton>
              </InputAdornment>
            ),
          } : {},
        }}
      />
      {Boolean(suggestions?.length) && <datalist id={list}>{suggestions!.map((s) => <option key={s} value={s} />)}</datalist>}
      <Menu anchorEl={anchor} open={anchor !== null} onClose={() => setAnchor(null)} slotProps={{ paper: { sx: { maxHeight: 360 } } }}>{items}</Menu>
    </>
  );
}

type RowsProps<T> = Readonly<{
  label: string; rows: readonly T[]; blank: () => T; onChange: (rows: T[]) => void; disabled?: boolean; help?: ReactNode; addLabel?: string;
  render: (row: T, set: (patch: Partial<T>) => void, index: number) => ReactNode;
}>;

/** Rows that can be added and removed. */
export function Rows<T>({ label, rows, blank, onChange, disabled, help, addLabel = 'Add a row', render }: RowsProps<T>) {
  return (
    <Stack spacing={0.75} role="group" aria-label={label}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{label}</Typography>
      {rows.map((row, i) => (
        <Stack key={i} direction="row" spacing={0.5} sx={{ alignItems: 'flex-start' }}>
          <Stack sx={{ flexGrow: 1, minWidth: 0, gap: 0.5 }}>{render(row, (patch) => onChange(rows.map((r, n) => (n === i ? { ...r, ...patch } : r))), i)}</Stack>
          {!disabled && <IconButton size="small" aria-label={`Remove row ${i + 1} of ${label}`} onClick={() => onChange(rows.filter((_, n) => n !== i))}><Close fontSize="small" /></IconButton>}
        </Stack>
      ))}
      {!disabled && <Button size="small" color="inherit" startIcon={<Add />} onClick={() => onChange([...rows, blank()])} sx={{ alignSelf: 'flex-start' }}>{addLabel}</Button>}
      {help && <Typography variant="caption" color="text.secondary">{help}</Typography>}
    </Stack>
  );
}

const OPERATORS: Record<string, string> = {
  equals: 'is', not_equals: 'is not', contains: 'contains', not_contains: 'does not contain', starts_with: 'starts with', ends_with: 'ends with',
  one_of: 'is one of', is_empty: 'is empty', not_empty: 'is not empty', gt: 'is more than', gte: 'is at least', lt: 'is less than', lte: 'is at most',
  is_true: 'is yes', is_false: 'is no', changed: 'was changed',
};
const ALONE = ['is_empty', 'not_empty', 'is_true', 'is_false', 'changed'];

type RulesProps = Readonly<{
  label: string; rules: readonly Rule[]; onChange: (rules: Rule[]) => void; operators: readonly string[]; offers?: readonly Offer[];
  disabled?: boolean; help?: ReactNode; leftLabel?: string; suggestions?: readonly string[];
}>;

/** Comparisons: in a step the left side is a value, on an event the name of a field. */
export function RulesField({ label, rules, onChange, operators, offers, disabled, help, leftLabel = 'Value', suggestions }: RulesProps) {
  return (
    <Rows
      label={label}
      rows={rules}
      blank={() => ({ left: '', op: 'equals', right: '' })}
      onChange={onChange}
      disabled={disabled}
      help={help}
      addLabel="Add a rule"
      render={(rule, set, i) => (
        <>
          <ValueField label={`${leftLabel} ${i + 1}`} value={rule.left} onChange={(left) => set({ left })} offers={offers} disabled={disabled} suggestions={suggestions} />
          <TextField select size="small" fullWidth label={`Compare ${i + 1}`} value={rule.op} disabled={disabled} onChange={(e) => set({ op: e.target.value })}>
            {operators.map((o) => <MenuItem key={o} value={o}>{OPERATORS[o] ?? o}</MenuItem>)}
          </TextField>
          {!ALONE.includes(rule.op) && <ValueField label={`With ${i + 1}`} value={rule.right} onChange={(right) => set({ right })} offers={offers} disabled={disabled} />}
        </>
      )}
    />
  );
}

type Pair = { key: string; value: unknown };
type Option = { key: string; label: string; when?: string };
type FieldProps = Readonly<{
  field: KindField; step: Step; value: unknown; onChange: (v: unknown) => void; catalog: Catalog; offers: readonly Offer[]; disabled: boolean;
}>;
const listOf = <T,>(value: unknown): T[] => (Array.isArray(value) ? value as T[] : []);

function Setting({ field, step, value, onChange, catalog, offers, disabled }: FieldProps) {
  const { label } = field;
  const help = field.help ?? undefined;
  const mine = field.template ? offers : [];
  const select = (choices: ReadonlyArray<{ value: string; label: string }>) => (
    <TextField select size="small" fullWidth label={label} value={asText(value)} required={field.required} disabled={disabled} helperText={help} onChange={(e) => onChange(e.target.value)}>
      {choices.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
    </TextField>
  );
  switch (field.type) {
    case 'select': return select(field.options!);
    case 'portal': return select(catalog.portals.filter((p) => !catalog.blocked.includes(p.id)).map((p) => ({ value: p.id, label: p.name })));
    case 'workflow': return select(catalog.workflows.map((w) => ({ value: w.id, label: w.name })));
    case 'boolean':
      return <FormControlLabel control={<Switch size="small" checked={value === true} disabled={disabled} onChange={(_, on) => onChange(on)} />} label={label} title={help} />;
    case 'number':
      return (
        <TextField
          type="number" size="small" fullWidth label={label} value={asText(value)} required={field.required} disabled={disabled} helperText={help}
          slotProps={{ htmlInput: { min: field.min!, max: field.max! } }}
          onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
        />
      );
    case 'list':
      return <ValueField label={label} value={listOf<string>(value).join('\n')} onChange={(v) => onChange(v === '' ? [] : v.split('\n'))} offers={mine} multiline disabled={disabled} help={['One per line.', help].filter(Boolean).join(' ')} />;
    case 'rules':
      return <RulesField label={label} rules={listOf<Rule>(value)} onChange={onChange} operators={catalog.operators.filter((o) => o !== 'changed')} offers={mine} disabled={disabled} help={help} />;
    case 'pairs':
      return (
        <Rows
          label={label} rows={listOf<Pair>(value)} blank={() => ({ key: '', value: '' })} onChange={onChange} disabled={disabled} help={help}
          render={(row, set, i) => (
            <>
              <ValueField label={`Name ${i + 1}`} value={row.key} onChange={(key) => set({ key })} disabled={disabled} suggestions={rowKeys(catalog, step)} />
              <ValueField label={`Value ${i + 1}`} value={row.value} onChange={(v) => set({ value: v })} offers={mine} disabled={disabled} multiline />
            </>
          )}
        />
      );
    case 'options':
      return (
        <Rows<Option>
          label={label} rows={listOf<Option>(value)} blank={() => ({ key: `choice_${listOf(value).length + 1}`, label: '' })} onChange={onChange}
          disabled={disabled} help={help} addLabel="Add a choice"
          render={(row, set, i) => (
            <>
              <ValueField label={`Label ${i + 1}`} value={row.label} onChange={(v) => set({ label: v })} disabled={disabled} />
              <ValueField label={`Key ${i + 1}`} value={row.key} onChange={(key) => set({ key })} disabled={disabled} />
              {step.kind !== 'approval' && <ValueField label={`When ${i + 1}`} value={row.when} onChange={(v) => set({ when: v })} disabled={disabled} />}
            </>
          )}
        />
      );
    case 'module': {
      const known = catalog.known.filter((k) => k.portal === step.config.portal && k.writable).map((k) => k.module);
      return <ValueField label={label} value={value} onChange={onChange} required={field.required} disabled={disabled} suggestions={known} help={known.length ? `Such as ${known.slice(0, 3).join(', ')}.` : 'The module of that portal.'} />;
    }
    default:
      return <ValueField label={label} value={value} onChange={onChange} offers={mine} multiline={field.type === 'longtext'} required={field.required} disabled={disabled} help={help} />;
  }
}

type Props = Readonly<{
  step: Step; catalog: Catalog; offers: readonly Offer[]; disabled: boolean;
  /** `field` names what changed, so typing on is one step back. */
  onChange: (patch: Partial<Step>, field: string) => void;
}>;

/** The settings of one step, from what its kind asks for. */
export function StepForm({ step, catalog, offers, disabled, onChange }: Props) {
  const kind = kindOf(catalog, step.kind);
  if (!kind) return <Typography variant="body2" color="error">This kind of step does not exist any more. Remove it.</Typography>;
  const fields = fieldsOf(catalog, kind);
  const value = (key: string) => settingOf(fields.find((f) => f.key === key)!, step.config);
  const without = hidden(kind.kind, value);
  if (kind.runs && !value('retries')) without.push('retryWait');
  return (
    <Stack spacing={1.5}>
      <Typography variant="body2" color="text.secondary">{kind.description}</Typography>
      <ValueField label="Name of the step" value={step.title} onChange={(title) => onChange({ title }, 'title')} disabled={disabled} help={`Others read it as ${step.id}.`} />
      {fields.filter((f) => !without.includes(f.key)).map((field) => (
        <Setting
          key={field.key} field={field} step={step} value={value(field.key)} catalog={catalog} offers={offers} disabled={disabled}
          onChange={(v) => onChange({ config: { ...step.config, [field.key]: v } }, field.key)}
        />
      ))}
    </Stack>
  );
}
