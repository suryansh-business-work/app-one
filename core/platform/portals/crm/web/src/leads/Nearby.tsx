/**
 * "Nearby leads": find leads around you (the browser's location) or around a city and, optionally, one of its areas
 * from the organization's location list (Settings › Lead locations), within 0.5 to 50 km. The search
 * shows a radar for at least 1.2 s, then how many leads it found; an active search is a chip that clears it.
 */
import { usePortal, useApi } from '@dashapp/platform-ui';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Slider from '@mui/material/Slider';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { placesPath, type Near, type Place } from './api.ts';

export const RADIUS = { min: 0.5, max: 50, step: 0.5, initial: 5, marks: [1, 2, 5, 10, 25, 50] } as const;
export const RADAR_MS = 1200;
export const GEO_TIMEOUT_MS = 15_000;

export type NearSearch = Near & { label: string };

/** The result line: none, one or many, plus the leads without a location. */
export function resultText(total: number, unlocated: number | null, radiusKm: number): string {
  const found = total === 0 ? `No leads within ${radiusKm} km.` : total === 1 ? `1 lead within ${radiusKm} km.` : `${total} leads within ${radiusKm} km.`;
  return unlocated ? `${found} ${unlocated === 1 ? '1 lead has' : `${unlocated} leads have`} no location.` : found;
}

/** Where the browser is (high accuracy, 15 s). */
export function locate(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('This browser cannot share its location.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => reject(new Error(e.code === 1 ? 'Allow location access to find leads near you.' : 'Your location could not be found. Try again or pick a city.')),
      { enableHighAccuracy: true, timeout: GEO_TIMEOUT_MS, maximumAge: 0 },
    );
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function NearbyDialog({ open, onClose, onSearch, initial }: Readonly<{ open: boolean; onClose: () => void; onSearch: (near: NearSearch) => void; initial?: NearSearch | null }>) {
  const { org } = usePortal();
  const places = useApi<{ items: Place[] }>(open ? placesPath(org.slug) : null);
  const [source, setSource] = useState<'me' | 'place'>('me');
  const [city, setCity] = useState('');
  const [area, setArea] = useState('');
  const areas = places.data?.items.find((p) => p.name === city)?.areas ?? [];
  const [radius, setRadius] = useState<number>(initial?.radiusKm ?? RADIUS.initial);
  const [error, setError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const search = async () => {
    setError(null);
    if (source === 'place' && !city) {
      setError('Pick a city');
      return;
    }
    setSearching(true);
    try {
      const [centre] = await Promise.all([
        source === 'me'
          ? locate().then((p) => ({ ...p, label: 'you' }))
          : Promise.resolve(places.data?.items.find((p) => p.name === city)).then((p) => {
            if (!p) throw new Error('Pick a city');
            const a = p.areas?.find((x) => x.name === area);
            // The server finds the centre from the location list (city, or its area).
            return a
              ? { lat: a.lat, lng: a.lng, city: p.name, area: a.name, label: `${a.name}, ${p.name}` }
              : { lat: p.lat, lng: p.lng, city: p.name, label: p.name };
          }),
        wait(RADAR_MS),
      ]);
      onSearch({ ...centre, radiusKm: radius });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The search failed');
    } finally {
      setSearching(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs" aria-labelledby="nearby-title">
      <DialogTitle id="nearby-title">Nearby leads</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <ToggleButtonGroup exclusive size="small" value={source} onChange={(_, v: 'me' | 'place' | null) => v && setSource(v)} aria-label="Search around">
            <ToggleButton value="me">Near me</ToggleButton>
            <ToggleButton value="place">Near a place</ToggleButton>
          </ToggleButtonGroup>
          {source === 'place' && (
            <TextField select size="small" label="City" required value={city} onChange={(e) => { setCity(e.target.value); setArea(''); }} error={error === 'Pick a city'} helperText={error === 'Pick a city' ? error : undefined}>
              {(places.data?.items ?? []).map((p) => <MenuItem key={p.name} value={p.name}>{p.name}</MenuItem>)}
            </TextField>
          )}
          {source === 'place' && (
            <TextField select size="small" label="Area" value={area} onChange={(e) => setArea(e.target.value)} disabled={!city || areas.length === 0} helperText={city && areas.length === 0 ? 'This city has no areas on the location list; the search starts at its centre.' : undefined}>
              <MenuItem value="">Whole city</MenuItem>
              {areas.map((a) => <MenuItem key={a.name} value={a.name}>{a.name}</MenuItem>)}
            </TextField>
          )}
          <Box>
            <Typography id="radius-label" variant="body2">Radius: {radius} km</Typography>
            <Slider
              aria-labelledby="radius-label"
              min={RADIUS.min}
              max={RADIUS.max}
              step={RADIUS.step}
              marks={RADIUS.marks.map((m) => ({ value: m, label: `${m}` }))}
              value={radius}
              onChange={(_, v) => setRadius(v as number)}
            />
          </Box>
          {searching && (
            <Stack role="status" direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Box aria-hidden sx={{ width: 24, height: 24, borderRadius: '50%', border: 2, borderColor: 'primary.main', animation: 'dash-radar 1.2s ease-out infinite', '@keyframes dash-radar': { from: { transform: 'scale(0.3)', opacity: 1 }, to: { transform: 'scale(1.4)', opacity: 0 } } }} />
              <Typography variant="body2">Looking for leads nearby…</Typography>
            </Stack>
          )}
          {error && error !== 'Pick a city' && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose}>Cancel</Button>
        <Button variant="contained" disabled={searching} onClick={() => void search()}>Search</Button>
      </DialogActions>
    </Dialog>
  );
}

export function NearbyChip({ near, onClear }: Readonly<{ near: NearSearch; onClear: () => void }>) {
  return <Chip color="primary" variant="outlined" label={`Within ${near.radiusKm} km of ${near.label}`} onDelete={onClear} />;
}
