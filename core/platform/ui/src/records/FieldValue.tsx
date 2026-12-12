import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { displayValue, optionLabel } from '../format.ts';
import type { Field } from '../types.ts';

const dash = <Typography component="span" color="text.disabled">—</Typography>;
const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();

/** Read-only display of one record value, by field type. */
export function FieldValue({ field, value }: Readonly<{ field: Field; value: unknown }>) {
  if (value === null || value === undefined || value === '') return dash;
  if (Array.isArray(value)) {
    if (value.length === 0) return dash;
    return (
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
        {value.map((item) => <Chip key={String(item)} variant="outlined" label={field.type === 'multiselect' ? optionLabel(field, String(item)) : String(item)} />)}
      </Stack>
    );
  }
  if (typeof value === 'number') return <span style={{ fontVariantNumeric: 'tabular-nums' }}>{displayValue(field, value)}</span>;
  const text = String(value);
  switch (field.type) {
    case 'select': return <Chip label={optionLabel(field, text)} />;
    case 'email': return <Link href={`mailto:${text}`} onClick={stop}>{text}</Link>;
    case 'phone': return <Link href={`tel:${text.replace(/[^\d+]/g, '')}`} onClick={stop} sx={{ whiteSpace: 'nowrap' }}>{text}</Link>;
    case 'url': return <Link href={text} target="_blank" rel="noopener noreferrer" onClick={stop}>{text.replace(/^https?:\/\//, '').slice(0, 40)}</Link>;
    case 'longtext': return <span title={text}>{text.length > 80 ? `${text.slice(0, 80)}…` : text}</span>;
    default: return <span>{displayValue(field, value)}</span>;
  }
}
