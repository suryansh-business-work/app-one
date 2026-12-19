import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import TextField from '@mui/material/TextField';
import { useId, type FocusEventHandler, type Ref } from 'react';
import { countryName } from '../i18n/formats.ts';
import { t } from '../i18n/texts.ts';

/** Country calling codes offered by `PhoneInput` (ISO code, name, dial code). India first, as the default. */
export const COUNTRY_DIALS: ReadonlyArray<{ code: string; name: string; dial: string }> = [
  { code: 'IN', name: 'India', dial: '+91' },
  { code: 'US', name: 'United States', dial: '+1' },
  { code: 'CA', name: 'Canada', dial: '+1' },
  { code: 'GB', name: 'United Kingdom', dial: '+44' },
  { code: 'AE', name: 'United Arab Emirates', dial: '+971' },
  { code: 'SA', name: 'Saudi Arabia', dial: '+966' },
  { code: 'QA', name: 'Qatar', dial: '+974' },
  { code: 'SG', name: 'Singapore', dial: '+65' },
  { code: 'MY', name: 'Malaysia', dial: '+60' },
  { code: 'AU', name: 'Australia', dial: '+61' },
  { code: 'NZ', name: 'New Zealand', dial: '+64' },
  { code: 'BD', name: 'Bangladesh', dial: '+880' },
  { code: 'LK', name: 'Sri Lanka', dial: '+94' },
  { code: 'NP', name: 'Nepal', dial: '+977' },
  { code: 'PK', name: 'Pakistan', dial: '+92' },
  { code: 'DE', name: 'Germany', dial: '+49' },
  { code: 'FR', name: 'France', dial: '+33' },
  { code: 'NL', name: 'Netherlands', dial: '+31' },
  { code: 'IE', name: 'Ireland', dial: '+353' },
  { code: 'ZA', name: 'South Africa', dial: '+27' },
];

export const DEFAULT_DIAL = '+91';
/** What a phone field may hold while typing: digits, spaces, +, - (at most 20). */
export const PHONE_TYPING = /^[0-9+\-\s()]{0,20}$/;

/** The digits of a number, for comparing two numbers (the last 10, as the CRM's duplicate check does). */
export function phoneKey(number: string, digits = 10): string {
  const only = number.replace(/\D/g, '');
  return only.length >= 7 ? only.slice(-digits) : '';
}

/** Splits "+91 98765 43210" into the dial code it starts with and the rest; a number without one keeps `fallback`. */
export function splitPhone(full: string, fallback = DEFAULT_DIAL): { dial: string; number: string } {
  const text = full.trim();
  if (!text.startsWith('+')) return { dial: fallback, number: text };
  const dials = [...new Set(COUNTRY_DIALS.map((c) => c.dial))].sort((a, b) => b.length - a.length);
  const compact = text.replace(/[\s()-]/g, '');
  const dial = dials.find((d) => compact.startsWith(d));
  if (!dial) return { dial: fallback, number: text };
  let seen = 0;
  let cut = 0;
  for (; seen < dial.length; cut += 1) if (!/[\s()-]/.test(text[cut]!)) seen += 1;
  return { dial, number: text.slice(cut).replace(/^[\s)-]+/, '').trim() };
}

/** "+91 98765 43210" from a dial code and a number (empty when there is no number). */
export const joinPhone = (dial: string, number: string): string => (number.trim() ? `${dial} ${number.trim()}` : '');

export type PhoneInputProps = Readonly<{
  label: string;
  /** The number without its dial code. */
  value: string;
  dial?: string;
  onChange: (number: string, dial: string) => void;
  /** `name` of the number input (the error summary focuses it). */
  name?: string;
  required?: boolean;
  error?: boolean;
  helperText?: string;
  disabled?: boolean;
  fullWidth?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onBlur?: FocusEventHandler;
}>;

/**
 * A phone number with a country-code select in front ("IN +91"). Typing is limited to digits, spaces, +, - and
 * brackets; `joinPhone(dial, number)` makes the stored value.
 */
export function PhoneInput({ label, value, dial = DEFAULT_DIAL, onChange, name, required, error, helperText, disabled, fullWidth = true, inputRef, onBlur }: PhoneInputProps) {
  const id = useId();
  const known = COUNTRY_DIALS.some((c) => c.dial === dial);
  const selected = COUNTRY_DIALS.find((c) => c.dial === dial)?.code ?? 'other';
  return (
    <TextField
      id={id}
      label={label}
      value={value}
      name={name}
      required={required}
      error={error}
      helperText={helperText ?? ' '}
      disabled={disabled}
      fullWidth={fullWidth}
      inputRef={inputRef}
      onBlur={onBlur}
      onChange={(e) => { if (PHONE_TYPING.test(e.target.value)) onChange(e.target.value, dial); }}
      slotProps={{
        htmlInput: { inputMode: 'tel', autoComplete: 'tel-national', maxLength: 20 },
        input: {
          startAdornment: (
            <Box sx={{ mr: 0.75, flexShrink: 0 }}>
              <Select
                variant="standard"
                disableUnderline
                value={selected}
                disabled={disabled}
                onChange={(e) => onChange(value, COUNTRY_DIALS.find((c) => c.code === e.target.value)!.dial)}
                renderValue={(code) => (code === 'other' ? dial : `${code} ${dial}`)}
                inputProps={{ 'aria-label': t('{{label}} country code', { label }) }}
                MenuProps={{ slotProps: { paper: { sx: { maxHeight: 320 } } } }}
                sx={{ fontSize: '0.8125rem', '& .MuiSelect-select': { py: 0.5, pr: '20px !important' } }}
              >
                {!known && <MenuItem value="other">{dial}</MenuItem>}
                {COUNTRY_DIALS.map((c) => <MenuItem key={c.code} value={c.code}>{countryName(c.code, c.name)} ({c.dial})</MenuItem>)}
              </Select>
            </Box>
          ),
        },
      }}
    />
  );
}
