import type { FieldOption } from '../types.ts';

/** Builds select options from labels; the value is the lowercase, hyphenated label ("Proposal sent" → "proposal-sent"). */
export function options(...labels: string[]): FieldOption[] {
  return labels.map((label) => ({ value: optionValue(label), label }));
}

export function optionValue(label: string): string {
  return label.toLowerCase().normalize('NFKD').replaceAll(/[^a-z0-9]+/g, '-').replaceAll(/^-|-$/g, '');
}

export const ENVIRONMENT_OPTIONS: FieldOption[] = [
  { value: 'all', label: 'All environments' },
  { value: 'staging', label: 'Staging' },
  { value: 'production', label: 'Production' },
];
