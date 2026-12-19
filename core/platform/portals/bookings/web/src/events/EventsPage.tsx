/** The Events section: the list at `/o/:org/events`, a new one at `…/new`, one at `…/:id` and its form at `…/:id/edit`. */
import { ModuleDataTable, notifySuccess, Problem, Loading, UrlTabs, useApi, useConfirm, usePortal, type ColumnFilter, type FileValue } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import Button from '@mui/material/Button';
import type { EventPage, SeriesPage } from '../api.ts';
import { Page, send, useDesk } from '../common.tsx';
import { EventForm } from './EventForm.tsx';
import { EventView } from './EventView.tsx';

const only = (value: string): ColumnFilter[] => [{ field: 'status', op: 'eq', value }];
const VIEWS: Array<{ value: string; label: string; filters: ColumnFilter[] }> = [
  { value: 'all', label: 'All', filters: [] }, { value: 'open', label: 'Open for booking', filters: only('published') }, { value: 'draft', label: 'Drafts', filters: only('draft') },
  { value: 'done', label: 'Done', filters: only('completed') }, { value: 'off', label: 'Cancelled', filters: only('cancelled') },
];

function List({ title }: Readonly<{ title: string }>) {
  const { go } = useDesk('events');
  const module = usePortal().definition.modules.find((m) => m.id === 'events')!;
  return (
    <Page title={title} description={module.description} actions={<Button variant="contained" color="inherit" startIcon={<Add />} onClick={() => go('/new')}>New event</Button>}>
      <UrlTabs label="Events by status" items={VIEWS}>
        {(value) => <ModuleDataTable key={value} module={module} tableId="booking-events" externalFilters={VIEWS.find((v) => v.value === value)!.filters} onRowClick={(r) => go(`/${r.id}`)} emptyText="No events here." />}
      </UrlTabs>
    </Page>
  );
}

function NewEvent() {
  const { api, go, open } = useDesk('events');
  return (
    <Page title="New event" description="It starts as a draft. Open it for booking when it is ready.">
      <EventForm
        repeats submit="Save event" onCancel={() => go('')}
        onSave={async (plan, rule) => {
          if (rule) return open('series', `/${(await send<SeriesPage>('POST', api('series'), { plan, rule, publish: false })).record.id}`);
          return go(`/${(await send<EventPage>('POST', api('events'), plan)).record.id}`);
        }}
      />
    </Page>
  );
}

function EditEvent({ id }: Readonly<{ id: string }>) {
  const { api, go } = useDesk('events');
  const confirm = useConfirm();
  const state = useApi<EventPage>(api(`events/${id}`));
  if (state.error) return <Problem error={state.error} retry={state.reload} />;
  if (!state.data) return <Loading />;
  const { record, plan, bookings } = state.data;
  const coming = bookings.filter((b) => b.status !== 'cancelled').length;
  return (
    <Page title={`Change ${plan.title}`} description="People who booked hear of a new time or place, and can then cancel with all their money back.">
      <EventForm
        plan={plan} picture={record.values.image as unknown as FileValue | undefined} submit="Save changes" onCancel={() => go(`/${id}`)}
        onSave={async (next) => {
          const moved = next.start !== plan.start || next.minutes !== plan.minutes || next.place !== plan.place;
          if (moved && coming > 0 && !await confirm({ title: 'Tell everybody?', message: `${coming} ${coming === 1 ? 'booking moves' : 'bookings move'} with it. They get a message now.`, confirmLabel: 'Save and tell them' })) return;
          await send('PUT', api(`events/${id}`), { version: record.version, plan: next });
          notifySuccess('The event is saved.');
          go(`/${id}`);
        }}
      />
    </Page>
  );
}

export function EventsPage({ title }: Readonly<{ title: string }>) {
  const { parts: [id, rest] } = useDesk('events');
  if (!id) return <List title={title} />;
  if (id === 'new') return <NewEvent />;
  return rest === 'edit' ? <EditEvent key={id} id={id} /> : <EventView key={id} id={id} />;
}
