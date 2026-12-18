/** Picks one employee from a list: type part of a name, code or job title. */
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { text, type Rec } from '../api.ts';

type Props = Readonly<{
  label: string;
  /** The employee's id, '' for nobody. */
  value: string;
  onChange: (id: string) => void;
  people: Rec[];
  error?: string;
  help?: string;
  /** What the empty box says ("Nobody"). */
  empty?: string;
}>;

const about = (p: Rec) => [text(p, 'employeeCode'), text(p, 'jobTitle')].filter(Boolean).join(' · ');

export function PersonPicker({ label, value, onChange, people, error, help, empty }: Props) {
  return (
    <Autocomplete
      fullWidth size="small" options={people} value={people.find((p) => p.id === value) ?? null} onChange={(_, next) => onChange(next?.id ?? '')}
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
      renderInput={(params) => <TextField {...params} label={label} placeholder={empty} error={!!error} helperText={error ?? help} />}
    />
  );
}
