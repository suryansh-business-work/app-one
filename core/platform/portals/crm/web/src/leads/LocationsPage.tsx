/**
 * Settings › Lead locations (Duncit's admin Location list as the CRM uses it): the cities leads are placed from, each
 * with its centre and its areas. A lead sits on its map-link pin, else its area's centre, else its city's; Nearby
 * starts from a city or an area of this list. Saving places every lead again in the background ("Locate leads").
 */
import { ApiError, JobsDrawer, notifyError, notifySuccess, SectionHeader, useApi, usePortal } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Loading, Problem } from '../common.tsx';
import { locationsPath, saveLocations, type Area, type LocationList, type Place } from './api.ts';

const num = (s: string) => (s.trim() === '' ? Number.NaN : Number(s));
const blank = (): Place => ({ name: '', lat: 0, lng: 0, areas: [] });

/** The list's problems as the server words them, keyed `cities.<i>.name`, `cities.<i>.areas.<j>.lat`, …. */
export function locationErrors(cities: readonly Place[]): Record<string, string> {
  const out: Record<string, string> = {};
  const seen: string[] = [];
  const bad = (lat: number, lng: number) => !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180;
  cities.forEach((c, i) => {
    const name = c.name.trim().toLowerCase();
    if (!name) out[`cities.${i}.name`] = 'City name is required';
    else if (seen.includes(name)) out[`cities.${i}.name`] = 'This city is already on the list';
    seen.push(name);
    if (bad(c.lat, c.lng)) out[`cities.${i}.lat`] = 'Enter a latitude from -90 to 90 and a longitude from -180 to 180';
    const areas: string[] = [];
    (c.areas ?? []).forEach((a, j) => {
      const an = a.name.trim().toLowerCase();
      if (!an) out[`cities.${i}.areas.${j}.name`] = 'Area name is required';
      else if (areas.includes(an)) out[`cities.${i}.areas.${j}.name`] = 'This area is already in the city';
      areas.push(an);
      if (bad(a.lat, a.lng)) out[`cities.${i}.areas.${j}.lat`] = 'Enter a latitude from -90 to 90 and a longitude from -180 to 180';
    });
  });
  return out;
}

function PointFields({ prefix, lat, lng, errors, onChange }: Readonly<{ prefix: string; lat: number; lng: number; errors: Record<string, string>; onChange: (lat: number, lng: number) => void }>) {
  const err = errors[`${prefix}.lat`];
  return (
    <>
      <TextField size="small" type="number" label="Latitude" value={Number.isNaN(lat) ? '' : lat} onChange={(e) => onChange(num(e.target.value), lng)} error={Boolean(err)} helperText={err} />
      <TextField size="small" type="number" label="Longitude" value={Number.isNaN(lng) ? '' : lng} onChange={(e) => onChange(lat, num(e.target.value))} error={Boolean(err)} />
    </>
  );
}

function Editor({ list, onSaved }: Readonly<{ list: LocationList; onSaved: () => void }>) {
  const { org } = usePortal();
  const [cities, setCities] = useState<Place[]>(() => list.cities.map((c) => ({ ...c, areas: c.areas ?? [] })));
  const [at, setAt] = useState(0);
  const [server, setServer] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);
  const errors = { ...server, ...(shown ? locationErrors(cities) : {}) };
  const city = cities[at];
  const change = (i: number, patch: Partial<Place>) => {
    setServer({});
    setCities((all) => all.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  };
  const changeArea = (j: number, patch: Partial<Area>) => change(at, { areas: city!.areas!.map((a, k) => (k === j ? { ...a, ...patch } : a)) });
  const save = async () => {
    setShown(true);
    if (Object.keys(locationErrors(cities)).length) return;
    setBusy(true);
    try {
      await saveLocations(org.slug, cities, list.revision);
      notifySuccess('Locations saved. Every lead is being placed again.');
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && Object.keys(e.fields).length) setServer(e.fields);
      notifyError(e instanceof Error ? e.message : 'Saving failed');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack spacing={2}>
      {shown && Object.keys(errors).length > 0 && <Alert severity="error">Fix the highlighted cities and areas.</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '260px 1fr' }, gap: 2 }}>
        <Paper variant="outlined" sx={{ maxHeight: 520, overflowY: 'auto' }}>
          <List dense aria-label="Cities">
            {cities.map((c, i) => (
              <ListItem key={i} disablePadding>
                <ListItemButton selected={i === at} onClick={() => setAt(i)}>
                  <ListItemText primary={c.name || 'New city'} secondary={`${c.areas!.length} areas`} slotProps={{ primary: { color: Object.keys(errors).some((k) => k.startsWith(`cities.${i}.`)) ? 'error' : undefined } }} />
                </ListItemButton>
              </ListItem>
            ))}
          </List>
          <Button startIcon={<Add />} sx={{ m: 1 }} onClick={() => { setCities((all) => [...all, blank()]); setAt(cities.length); }}>Add city</Button>
        </Paper>
        {city ? (
          <Stack spacing={2}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <TextField size="small" label="City" required value={city.name} onChange={(e) => change(at, { name: e.target.value })} error={Boolean(errors[`cities.${at}.name`])} helperText={errors[`cities.${at}.name`]} />
              <PointFields prefix={`cities.${at}`} lat={city.lat} lng={city.lng} errors={errors} onChange={(lat, lng) => change(at, { lat, lng })} />
              <IconButton aria-label={`Remove ${city.name || 'this city'}`} color="error" onClick={() => { setCities((all) => all.filter((_, j) => j !== at)); setAt(Math.max(0, at - 1)); }}><DeleteOutline /></IconButton>
            </Stack>
            <Typography variant="subtitle2">Areas</Typography>
            {city.areas!.length === 0 && <Typography variant="body2" color="text.secondary">No areas yet. Leads in this city sit on its centre until you add the areas they name.</Typography>}
            {city.areas!.map((a, j) => (
              <Stack key={j} direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                <TextField size="small" label="Area" required value={a.name} onChange={(e) => changeArea(j, { name: e.target.value })} error={Boolean(errors[`cities.${at}.areas.${j}.name`])} helperText={errors[`cities.${at}.areas.${j}.name`]} />
                <PointFields prefix={`cities.${at}.areas.${j}`} lat={a.lat} lng={a.lng} errors={errors} onChange={(lat, lng) => changeArea(j, { lat, lng })} />
                <IconButton aria-label={`Remove ${a.name || 'this area'}`} onClick={() => change(at, { areas: city.areas!.filter((_, k) => k !== j) })}><DeleteOutline /></IconButton>
              </Stack>
            ))}
            <Button startIcon={<Add />} sx={{ alignSelf: 'flex-start' }} onClick={() => change(at, { areas: [...city.areas!, { name: '', lat: city.lat, lng: city.lng }] })}>Add area</Button>
          </Stack>
        ) : <Typography color="text.secondary">Add a city to start.</Typography>}
      </Box>
      <Button variant="contained" sx={{ alignSelf: 'flex-start' }} disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save locations'}</Button>
    </Stack>
  );
}

export function LocationsPage({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const list = useApi<LocationList>(locationsPath(org.slug));
  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="The cities and areas leads are placed from. A lead sits on its map-link pin, else its area, else its city; Nearby starts from here."
        actions={<JobsDrawer kind="lead-locate" title="Locating leads" />}
      />
      {list.loading && !list.data && <Loading />}
      {list.error && !list.data && <Problem error={list.error} retry={list.reload} />}
      {list.data && <Editor key={list.data.revision} list={list.data} onSaved={list.reload} />}
    </Stack>
  );
}
