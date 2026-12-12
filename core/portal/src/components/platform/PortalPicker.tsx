import { Box, Checkbox, FormControlLabel, Link, Stack, Typography } from '@mui/material';
import type { Catalog } from './shared.tsx';

type Props = Readonly<{ catalog: Catalog; value: string[]; onChange: (portals: string[]) => void; error?: string }>;

/** Compact checkbox grid of the portals, grouped like the catalog. */
export function PortalPicker({ catalog, value, onChange, error }: Props) {
  const selected = new Set(value);
  const toggle = (id: string, on: boolean) => onChange(on ? [...value, id] : value.filter((p) => p !== id));

  return (
    <Box component="fieldset" sx={{ border: 1, borderColor: error ? 'error.main' : 'divider', borderRadius: 1, m: 0, px: 1.5, pt: 0.5, pb: 1, minWidth: 0 }}>
      <Stack component="legend" direction="row" spacing={1} sx={{ px: 0.5, alignItems: 'baseline' }}>
        <Typography variant="caption" sx={{ fontWeight: 600, color: 'text.primary' }}>Portals ({value.length}/{catalog.apps.length})</Typography>
        <Link component="button" type="button" variant="caption" onClick={() => onChange(catalog.apps.map((a) => a.id))}>All</Link>
        <Link component="button" type="button" variant="caption" onClick={() => onChange([])}>None</Link>
      </Stack>
      <Stack spacing={0.75}>
        {catalog.groups.map((group) => {
          const apps = catalog.apps.filter((a) => a.group === group.id);
          if (apps.length === 0) return null;
          return (
            <Box key={group.id}>
              <Typography variant="overline" color="text.secondary" sx={{ lineHeight: 1.8, fontSize: 10.5 }}>{group.name}</Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(124px, 1fr))', columnGap: 1 }}>
                {apps.map((app) => (
                  <FormControlLabel
                    key={app.id} title={app.summary} sx={{ m: 0, minWidth: 0, '& .MuiFormControlLabel-label': { fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }}
                    control={<Checkbox size="small" sx={{ p: 0.5 }} checked={selected.has(app.id)} onChange={(event) => toggle(app.id, event.target.checked)} />}
                    label={app.name}
                  />
                ))}
              </Box>
            </Box>
          );
        })}
      </Stack>
      {error && <Typography variant="caption" color="error">{error}</Typography>}
    </Box>
  );
}
