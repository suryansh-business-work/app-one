/** Services, team and rooms, and places: their records, and what belongs to them (who does it, when it is open). */
import { Card, Empty, Form, FormCheckboxes, FormSubmit, ModuleSection, notifySuccess, UrlTabs, useApi, usePortal, useSchemaForm, y, type FormOption } from '@dashapp/platform-ui';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState, type ReactNode } from 'react';
import type { Crew } from '../api.ts';
import { Loaded, Page, send, useDesk, useOptions } from '../common.tsx';
import { HoursEditor } from './HoursEditor.tsx';

/** The records of a module on one tab, and something about one of them on the other. */
function TwoTabs({ module: id, title, about, first = [], children }: Readonly<{ module: string; title: string; about: string; first?: FormOption[]; children: (chosen: string) => ReactNode }>) {
  const module = usePortal().definition.modules.find((m) => m.id === id)!;
  return (
    <UrlTabs label={title} items={[{ value: 'list', label: title }, { value: 'more', label: about }]}>
      {(tab) => (tab === 'list' ? <ModuleSection module={module} title={title} level={1} /> : <Of module={id} title={about} first={first}>{children}</Of>)}
    </UrlTabs>
  );
}

function Of({ module, title, first, children }: Readonly<{ module: string; title: string; first: FormOption[]; children: (chosen: string) => ReactNode }>) {
  const options = [...first, ...useOptions(module)];
  const [picked, setPicked] = useState('');
  const chosen = picked || options[0]?.value;
  if (!chosen) return <Page title={title}><Empty>Add one first.</Empty></Page>;
  return (
    <Page title={title}>
      <TextField select label="Of" value={chosen} onChange={(e) => setPicked(e.target.value)} sx={{ maxWidth: 420 }}>
        {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
      </TextField>
      <div key={chosen}>{children(chosen)}</div>
    </Page>
  );
}

const ids = y.array(y.string().required()).required();
const crewSchema = y.object({ people: ids, rooms: ids, equipment: ids });

function CrewForm({ service, crew }: Readonly<{ service: string; crew: Crew }>) {
  const { api } = useDesk();
  const people = useOptions('resources', { kind: 'person', active: 'true' });
  const rooms = useOptions('resources', { kind: 'room', active: 'true' });
  const equipment = useOptions('resources', { kind: 'equipment', active: 'true' });
  const form = useSchemaForm(crewSchema, {
    defaultValues: crew,
    onSubmit: async (next) => {
      await send('PUT', api(`services/${service}/crew`), next);
      notifySuccess('Saved.');
    },
  });
  if (people.length + rooms.length + equipment.length === 0) return <Empty>Add people, rooms or equipment under Team and rooms first.</Empty>;
  return (
    <Form form={form} label="Who and what it needs">
      <Card>
        <Stack spacing={2}>
          {people.length > 0 && <FormCheckboxes name="people" label="People who do it" hint="One of them is booked each time." options={people} />}
          {rooms.length > 0 && <FormCheckboxes name="rooms" label="Rooms where it can be" hint="One of them is booked each time." options={rooms} />}
          {equipment.length > 0 && <FormCheckboxes name="equipment" label="Equipment it needs" hint="All of it is booked each time." options={equipment} />}
        </Stack>
      </Card>
      <div><FormSubmit>Save</FormSubmit></div>
    </Form>
  );
}

function CrewOf({ service }: Readonly<{ service: string }>) {
  const { api } = useDesk();
  return <Loaded state={useApi<Crew>(api(`services/${service}/crew`))}>{(crew) => <CrewForm service={service} crew={crew} />}</Loaded>;
}

type Section = Readonly<{ title: string }>;
export const ServicesSection = ({ title }: Section) => <TwoTabs module="services" title={title} about="Who does it">{(id) => <CrewOf service={id} />}</TwoTabs>;

const COMMON: FormOption[] = [{ value: 'common', label: 'Everyone and everywhere' }];
export const ResourcesSection = ({ title }: Section) => (
  <TwoTabs module="resources" title={title} about="Working hours" first={COMMON}>
    {(id) => <HoursEditor owner={id} inherits={id === 'common' ? '' : 'The hours of its place, or those of everyone,'} />}
  </TwoTabs>
);
export const PlacesSection = ({ title }: Section) => <TwoTabs module="places" title={title} about="Opening hours">{(id) => <HoursEditor owner={id} inherits="The hours of everyone" />}</TwoTabs>;
