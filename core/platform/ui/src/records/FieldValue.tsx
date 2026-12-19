import LinkOutlined from '@mui/icons-material/LinkOutlined';
import Chip from '@mui/material/Chip';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useContext } from 'react';
import { t } from '../i18n/texts.ts';
import { PortalContext } from '../context.ts';
import { fileList } from '../fields.ts';
import { displayValue, optionLabel } from '../format.ts';
import type { Field, RefLink } from '../types.ts';
import { FileChips } from './FileChips.tsx';

const dash = <Typography component="span" color="text.disabled">—</Typography>;
const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();

/** A linked record as a chip with its title (from the record's `refs`), or its id when the title is not known. */
function RefValue({ id, link }: Readonly<{ id: string; link?: RefLink }>) {
  const title = link?.id === id && link.title ? link.title : id;
  const deleted = link?.id === id && link.deleted;
  return (
    <Chip
      variant="outlined" icon={<LinkOutlined />} label={deleted ? t('{{title}} (deleted)', { title }) : title}
      sx={deleted ? { color: 'text.disabled', textDecoration: 'line-through' } : { maxWidth: 240 }}
    />
  );
}

/** Files of a file field, as chips with thumbnails that open or download them. */
function FilesValue({ value }: Readonly<{ value: unknown }>) {
  const org = useContext(PortalContext)?.org.slug ?? null;
  const files = fileList(value);
  return files.length === 0 ? dash : <FileChips files={files} org={org} />;
}

/** Read-only display of one record value, by field type. `link` is the linked record of a ref field. */
export function FieldValue({ field, value, link }: Readonly<{ field: Field; value: unknown; link?: RefLink }>) {
  if (value === null || value === undefined || value === '') return dash;
  if (field.type === 'file') return <FilesValue value={value} />;
  if (field.type === 'ref') return typeof value === 'string' ? <RefValue id={value} link={link} /> : dash;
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
