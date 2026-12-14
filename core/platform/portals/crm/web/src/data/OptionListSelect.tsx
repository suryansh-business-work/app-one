/**
 * A select whose choices come from a managed option list (Data › Option lists): the list's active names in order,
 * with "Other" always last, as Duncit's lead forms read `managedOptionService.activeNames(group)`. A value no longer
 * in the list (an entry made inactive or deleted later) stays shown and selected, so existing leads keep their
 * entries; only new picks lose the option. For lead forms and dynamic fields that take their options from a list.
 */
import { usePortal } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import TextField from '@mui/material/TextField';
import { useEffect, useState } from 'react';
import { optionNames } from './api.ts';

/** The names a lead form offers from list `key` (null while loading; just "Other" for an unknown list). */
export function useOptionListNames(key: string | null): { names: string[] | null; error: string | null } {
  const { org } = usePortal();
  const [state, setState] = useState<{ key: string | null; names: string[] | null; error: string | null }>({ key: null, names: null, error: null });
  useEffect(() => {
    if (!key) return;
    let live = true;
    optionNames(org.slug, key)
      .then((r) => { if (live) setState({ key, names: r.names, error: null }); })
      .catch((e: unknown) => { if (live) setState({ key, names: null, error: e instanceof Error ? e.message : 'The options could not be loaded.' }); });
    return () => { live = false; };
  }, [org.slug, key]);
  return state.key === key ? { names: state.names, error: state.error } : { names: null, error: null };
}

/** The choices to show: the list's names, plus any current values that are no longer in it. */
export function choicesWith(names: readonly string[], current: readonly string[]): string[] {
  const missing = current.filter((v) => v && !names.includes(v));
  return [...names, ...missing];
}

type Props = Readonly<{
  /** The option list's key. */
  listKey: string;
  label: string;
  value: string | string[];
  onChange: (value: string | string[]) => void;
  multiple?: boolean;
  required?: boolean;
  disabled?: boolean;
  error?: string;
  helperText?: string;
}>;

export function OptionListSelect({ listKey, label, value, onChange, multiple, required, disabled, error, helperText }: Props) {
  const { names, error: loadError } = useOptionListNames(listKey);
  const current = Array.isArray(value) ? value : value ? [value] : [];
  const choices = choicesWith(names ?? [], current);
  return (
    <TextField
      select size="small" fullWidth label={label} required={required} disabled={disabled || names === null}
      value={multiple ? current : (current[0] ?? '')}
      onChange={(e) => onChange(e.target.value as string | string[])}
      error={Boolean(error || loadError)}
      helperText={error ?? loadError ?? helperText ?? (names === null ? 'Loading options…' : undefined)}
      slotProps={{ select: { multiple } }}
    >
      {!multiple && !required && <MenuItem value=""><em>None</em></MenuItem>}
      {choices.map((n) => (
        <MenuItem key={n} value={n}>{names?.includes(n) ? n : `${n} (no longer offered)`}</MenuItem>
      ))}
    </TextField>
  );
}
