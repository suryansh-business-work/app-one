/** The form field for one employee of a list: type part of a name, code or job title. The form holds the id, '' for nobody. */
import { useFormField } from '@dashapp/platform-ui';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { text, type Rec } from '../api.ts';

type Props = Readonly<{
  name: string;
  label: string;
  people: Rec[];
  hint?: string;
  /** What the empty box says ("Nobody"). */
  empty?: string;
}>;

const about = (p: Rec) => [text(p, 'employeeCode'), text(p, 'jobTitle')].filter(Boolean).join(' · ');

export function PersonPicker({ name, label, people, hint, empty }: Props) {
  const { value, onChange, onBlur, inputRef, error } = useFormField<string>(name);
  return (
    <Autocomplete
      fullWidth onBlur={onBlur} options={people} value={people.find((p) => p.id === value) ?? null} onChange={(_, next) => onChange(next?.id ?? '')}
      getOptionLabel={(p) => text(p, 'name')} getOptionKey={(p) => p.id} isOptionEqualToValue={(a, b) => a.id === b.id}
      filterOptions={(all, { inputValue }) => {
        const words = inputValue.trim().toLowerCase();
        return all.filter((p) => `${text(p, 'name')} ${about(p)} ${text(p, 'email')}`.toLowerCase().includes(words));
      }}
      noOptionsText="Nobody matches"
      renderOption={({ key, ...props }, p) => (
        <Box component="li" key={key} {...props}>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2">{text(p, 'name')}</Typography>
            {about(p) && <Typography variant="caption" color="text.secondary" component="div">{about(p)}</Typography>}
          </Box>
        </Box>
      )}
      renderInput={(params) => <TextField {...params} name={name} inputRef={inputRef} label={label} placeholder={empty} error={Boolean(error)} helperText={error ?? hint} />}
    />
  );
}
