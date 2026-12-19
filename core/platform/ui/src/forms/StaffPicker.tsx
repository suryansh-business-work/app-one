import Autocomplete from '@mui/material/Autocomplete';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState, type FocusEventHandler, type Ref } from 'react';
import { t } from '../i18n/texts.ts';
import { useOrgSlug } from '../engine/org.ts';
import { staffByEmails, useStaffSearch, type StaffMember } from '../engine/staff.ts';
import { initials } from '../layout/DetailPage.tsx';
import { tokens } from '../theme.ts';

export type StaffPickerProps = Readonly<{
  label: string;
  /** The picked member's email, or null. */
  value: string | null;
  onChange: (member: StaffMember | null) => void;
  /** `name` of the input (the error summary focuses it). */
  name?: string;
  required?: boolean;
  error?: boolean;
  helperText?: string;
  /** An old free-text owner shown under the field ("Previously: Asha"). */
  legacy?: string | null;
  disabled?: boolean;
  /** Members to offer instead of the staff directory (tests, a fixed team). */
  options?: readonly StaffMember[];
  inputRef?: Ref<HTMLInputElement>;
  onBlur?: FocusEventHandler;
}>;

/** A member as the picker shows them: `removed` for an email the directory no longer knows. */
type Shown = StaffMember & { removed?: boolean };

const label = (m: StaffMember) => m.name;
const sameEmail = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** Someone the directory no longer knows (removed from the organization): shown by their email. */
const removedMember = (email: string): Shown => ({ email, name: email, role: 'member', removed: true });

/**
 * Picks one member of the organization's staff directory: type to search by name or email (debounced, server-side),
 * each option shows the avatar, name and email. A saved email the first page does not include is looked up once, so
 * the field always shows the person's name ("(removed)" for someone no longer in the organization).
 */
export function StaffPicker({ label: fieldLabel, value, onChange, name, required, error, helperText, legacy, disabled, options, inputRef, onBlur }: StaffPickerProps) {
  const org = useOrgSlug();
  const [input, setInput] = useState('');
  const [open, setOpen] = useState(false);
  const search = useStaffSearch(input, { enabled: !options && open });
  const [resolved, setResolved] = useState<Shown | null>(null);

  const pool: Shown[] = useMemo(
    () => (options ? options.filter((m) => !input || `${m.name} ${m.email}`.toLowerCase().includes(input.toLowerCase())) : search.items),
    [options, search.items, input],
  );
  const current: Shown | null = useMemo(
    () => (value ? [...(options ?? []), ...search.items, ...(resolved ? [resolved] : [])].find((m) => sameEmail(m.email, value)) ?? null : null),
    [value, options, search.items, resolved],
  );

  useEffect(() => {
    if (!value || options || !org || current) return undefined;
    const controller = new AbortController();
    staffByEmails(org, [value], controller.signal)
      .catch(() => [] as StaffMember[])
      .then((found) => { if (!controller.signal.aborted) setResolved(found[0] ?? removedMember(value)); });
    return () => controller.abort();
  }, [value, options, org, current]);

  const hint = helperText ?? (legacy ? t('Previously: {{name}}', { name: legacy }) : ' ');
  const shown: Shown | null = current ?? (value ? { email: value, name: value, role: 'member' } : null);

  return (
    <Autocomplete<Shown, false, false, false>
      value={shown}
      sx={{ minWidth: 180 }}
      options={shown && !pool.some((m) => sameEmail(m.email, shown.email)) ? [shown, ...pool] : pool}
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      onBlur={onBlur}
      onChange={(_, next) => onChange(next)}
      onInputChange={(_, next, reason) => { if (reason === 'input') setInput(next); if (reason === 'clear') setInput(''); }}
      filterOptions={(list) => list}
      getOptionLabel={label}
      getOptionKey={(m) => m.email}
      isOptionEqualToValue={(a, b) => sameEmail(a.email, b.email)}
      loading={!options && search.loading}
      disabled={disabled}
      noOptionsText={input ? t('Nobody matches') : t('No staff yet')}
      renderOption={(props, member) => {
        const { key, ...rest } = props as typeof props & { key: string };
        return (
          <Box component="li" key={key} {...rest} sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
            <Avatar aria-hidden sx={{ width: 30, height: 30, fontSize: '0.8125rem', bgcolor: tokens.violetSoft, color: tokens.violet }}>{initials(label(member))}</Avatar>
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="body2" noWrap>{label(member)}{member.removed && ' (removed)'}</Typography>
              {member.name !== member.email && <Typography variant="caption" color="text.secondary" noWrap component="div">{member.email}</Typography>}
            </Box>
          </Box>
        );
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={fieldLabel}
          name={name}
          inputRef={inputRef}
          required={required}
          error={error || Boolean(search.error)}
          helperText={search.error ? t('Staff could not be loaded: {{message}}', { message: search.error.message }) : hint}
          slotProps={{
            ...params.slotProps,
            input: {
              ...params.slotProps.input,
              endAdornment: (
                <>
                  {!options && search.loading && open ? <CircularProgress size={16} aria-label={t('Searching staff')} /> : null}
                  {params.slotProps.input.endAdornment}
                </>
              ),
            },
          }}
        />
      )}
    />
  );
}
