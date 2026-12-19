/** The Bookings section: the list at `/o/:org/bookings`, a new one at `…/new`, one at `…/:id`. */
import { ModuleDataTable, UrlTabs, usePortal, type ColumnFilter } from '@dashapp/platform-ui';
import Add from '@mui/icons-material/Add';
import Button from '@mui/material/Button';
import { Page, useDesk } from '../common.tsx';
import { BookingView } from './BookingView.tsx';
import { NewBooking } from './NewBooking.tsx';

const status = (value: string): ColumnFilter[] => [{ field: 'status', op: 'eq', value }];
const VIEWS = [
  { value: 'all', label: 'All', filters: [] }, { value: 'pending', label: 'Waiting', filters: status('pending') }, { value: 'confirmed', label: 'Confirmed', filters: status('confirmed') },
  { value: 'completed', label: 'Done', filters: status('completed') }, { value: 'no-show', label: 'Did not come', filters: status('no-show') },
  { value: 'cancelled', label: 'Cancelled', filters: status('cancelled') },
];

function List({ title }: Readonly<{ title: string }>) {
  const { go } = useDesk();
  const module = usePortal().definition.modules.find((m) => m.id === 'bookings')!;
  return (
    <Page title={title} description={module.description} actions={<Button variant="contained" color="inherit" startIcon={<Add />} onClick={() => go('/new')}>New booking</Button>}>
      <UrlTabs label="Bookings by status" items={VIEWS}>
        {(value) => (
          <ModuleDataTable
            key={value} module={module} tableId="bookings" externalFilters={VIEWS.find((v) => v.value === value)!.filters} onRowClick={(r) => go(`/${r.id}`)}
            searchPlaceholder="Search names, numbers, phones" emptyText="No bookings here."
          />
        )}
      </UrlTabs>
    </Page>
  );
}

export function BookingsPage({ title }: Readonly<{ title: string }>) {
  const { parts: [id] } = useDesk();
  if (!id) return <List title={title} />;
  return id === 'new' ? <NewBooking /> : <BookingView key={id} id={id} />;
}
