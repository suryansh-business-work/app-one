/**
 * Settings › Lead locations: the cities leads are placed from, each
 * with its centre and its areas. A lead sits on its map-link pin, else its area's centre, else its city's; Nearby
 * starts from a city or an area of this list. Saving places every lead again in the background ("Locate leads").
 */
import { Form, FormNumber, FormSubmit, FormText, JobsDrawer, notifySuccess, SectionHeader, useApi, usePortal, useSchemaForm } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import DeleteOutline from '@mui/icons-material/DeleteOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { Loading, Problem } from '../common.tsx';
import { locationsSchema } from '../schemas.ts';
import { locationsPath, saveLocations, type Area, type LocationList, type Place } from './api.ts';

const blank = (): Place => ({ name: '', lat: 0, lng: 0, areas: [] });

/** The name and the point of a city or an area. */
function PlaceFields({ at, label }: Readonly<{ at: string; label: string }>) {
  return (
    <>
      <FormText name={`${at}.name`} label={label} required />
      <FormNumber name={`${at}.lat`} label="Latitude" />
      <FormNumber name={`${at}.lng`} label="Longitude" />
    </>
  );
}

function Editor({ list, onSaved }: Readonly<{ list: LocationList; onSaved: () => void }>) {
  const { org } = usePortal();
  const [at, setAt] = useState(0);
  const form = useSchemaForm(locationsSchema, {
    defaultValues: { cities: list.cities.map((c) => ({ ...c, areas: c.areas ?? [] })) },
    onSubmit: async ({ cities }) => {
      await saveLocations(org.slug, cities, list.revision);
      notifySuccess('Locations saved. Every lead is being placed again.');
      onSaved();
    },
  });
  const cities = form.watch('cities');
  const city = cities[at];
  /** A new list of cities, or of the open city's areas. Messages belong to a place in it, so they go. */
  const put = (next: Place[]) => {
    form.clearErrors();
    form.setValue('cities', next as typeof cities);
  };
  const putAreas = (areas: Area[]) => put(cities.map((c, i) => (i === at ? { ...c, areas } : c)));
  return (
    <Form form={form}>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '260px 1fr' }, gap: 2 }}>
        <Paper variant="outlined" sx={{ maxHeight: 520, overflowY: 'auto' }}>
          <List dense aria-label="Cities">
            {cities.map((c, i) => (
              <ListItem key={i} disablePadding>
                <ListItemButton selected={i === at} onClick={() => setAt(i)}>
                  <ListItemText primary={c.name || 'New city'} secondary={`${c.areas.length} areas`} slotProps={{ primary: { color: Object.keys(form.errors).some((k) => k.startsWith(`cities.${i}.`)) ? 'error' : undefined } }} />
                </ListItemButton>
              </ListItem>
            ))}
          </List>
          <Button startIcon={<Add />} sx={{ m: 1 }} onClick={() => { put([...cities, blank()]); setAt(cities.length); }}>Add city</Button>
        </Paper>
        {city ? (
          <Stack key={at} spacing={2}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: 'flex-start' }}>
              <PlaceFields at={`cities.${at}`} label="City" />
              <IconButton aria-label={`Remove ${city.name || 'this city'}`} color="error" onClick={() => { put(cities.filter((_, j) => j !== at)); setAt(Math.max(0, at - 1)); }}><DeleteOutline /></IconButton>
            </Stack>
            <Typography variant="subtitle2">Areas</Typography>
            {city.areas.length === 0 && <Typography variant="body2" color="text.secondary">No areas yet. Leads in this city sit on its centre until you add the areas they name.</Typography>}
            {city.areas.map((a, j) => (
              <Stack key={j} direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: 'flex-start' }}>
                <PlaceFields at={`cities.${at}.areas.${j}`} label="Area" />
                <IconButton aria-label={`Remove ${a.name || 'this area'}`} onClick={() => putAreas(city.areas.filter((_, k) => k !== j))}><DeleteOutline /></IconButton>
              </Stack>
            ))}
            <Button startIcon={<Add />} sx={{ alignSelf: 'flex-start' }} onClick={() => putAreas([...city.areas, { name: '', lat: city.lat, lng: city.lng }])}>Add area</Button>
          </Stack>
        ) : <Typography color="text.secondary">Add a city to start.</Typography>}
      </Box>
      <FormSubmit color="primary" sx={{ alignSelf: 'flex-start' }}>Save locations</FormSubmit>
    </Form>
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
