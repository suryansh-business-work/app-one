/** A reference typed in, or picked from the payments the portal knows: search by its number, customer or bank reference. */
import { formatMoney, listQuery, moduleApi, useApi, useDebounced, usePortal, withQuery, type PortalRecord } from '@dashapp/platform-ui';
import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import { num, str, type RecordPage } from './api.ts';

const about = (r: PortalRecord) => [str(r.values.reference), str(r.values.customer), formatMoney(num(r.values.total))].filter(Boolean).join(' · ');

export function ReferencePicker({ label, value, onChange, error }: Readonly<{ label: string; value: string; onChange: (value: string) => void; error?: string }>) {
  const { org } = usePortal();
  const words = useDebounced(value.trim(), 300);
  const found = useApi<RecordPage>(words.length > 1 ? withQuery(moduleApi(org.slug, 'payments'), listQuery({ q: words, pageSize: 10 })) : null);
  return (
    <Autocomplete<PortalRecord, false, false, true>
      freeSolo fullWidth options={found.data?.items ?? []} filterOptions={(all) => all} inputValue={value}
      onInputChange={(_, next) => onChange(next)} getOptionLabel={(o) => (typeof o === 'string' ? o : str(o.values.reference))}
      renderOption={(props, r) => <li {...props} key={r.id}>{about(r)}</li>}
      renderInput={(props) => <TextField {...props} label={label} size="small" error={Boolean(error)} helperText={error ?? 'Type to find a payment, or write any number.'} />}
    />
  );
}
