/** The screens of the organization's apps that had errors, the most first. The Logs portal tells of them. */
import {
  Card, DataTable, DetailDrawer, Empty, formatDateTime, KeyValues, Loading, orgApi, Problem, SectionHeader, StatusChip, useApi, usePortal, withQuery,
} from '@dashapp/platform-ui';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { AppError, ScreenRow, ScreensAnswer } from './api.ts';
import { BugChip, SelectField } from './common.tsx';

const DAYS = [{ value: '1', label: 'A day' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }];
const STATES: Record<string, string> = { resolved: 'Resolved', ignored: 'Ignored' };

export const screenName = (row: ScreenRow): string => row.page || 'No page given';

function OneError({ error }: Readonly<{ error: AppError }>) {
  const state = STATES[error.status];
  return (
    <Card title={error.title}>
      <Stack spacing={1}>
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
          {state && <StatusChip label={state} />}
          {error.bug ? <BugChip bug={error.bug} /> : <Typography variant="body2" color="text.secondary">No open bug.</Typography>}
        </Stack>
        <KeyValues items={[
          ['Times seen', error.total], ['People', error.people], ['Last seen', formatDateTime(error.lastSeenAt)], ['Part of the screen', error.component],
          ['Version', error.release], ['Environment', error.environment],
        ]} />
      </Stack>
    </Card>
  );
}

export function Screens({ title }: Readonly<{ title: string }>) {
  const { org } = usePortal();
  const [app, setApp] = useState('');
  const [days, setDays] = useState('30');
  const [crashed, setCrashed] = useState(true);
  const [open, setOpen] = useState<ScreenRow | null>(null);
  const { data, error, reload } = useApi<ScreensAnswer>(withQuery(`${orgApi(org.slug)}/screens`, new URLSearchParams({ app, days, crashed: String(crashed) }).toString()));
  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description="Screens of your apps that stopped working or had errors, as the Logs portal tells it. An error that is seen often enough becomes a bug by itself: see Settings." />
      {error && <Problem error={error} retry={reload} />}
      {!data && !error && <Loading />}
      {data?.apps.length === 0 && <Empty>No app has sent an error yet. Make a key for it in the Logs portal.</Empty>}
      {data && data.apps.length > 0 && (
        <>
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
            <SelectField label="App" width={200} all="All apps" options={data.apps.filter(Boolean).map((value) => ({ value, label: value }))} value={app} onChange={setApp} />
            <SelectField label="Period" width={130} options={DAYS} value={days} onChange={setDays} />
            <FormControlLabel control={<Switch checked={crashed} onChange={(e) => setCrashed(e.target.checked)} />} label="Only screens that stopped working" />
          </Stack>
          <DataTable
            tableId="tests.screens" ariaLabel="Screens" savedViews={false} rows={data.items} getRowId={(r) => `${r.app} ${r.page}`} rowLabel={screenName} onRowClick={setOpen}
            emptyText="No screen of this choice had an error."
            columns={[
              { field: 'page', header: 'Screen', value: screenName },
              { field: 'app', header: 'App' },
              { field: 'total', header: 'Times', type: 'number', align: 'right' },
              { field: 'kinds', header: 'Different errors', type: 'number', align: 'right' },
              { field: 'people', header: 'People', type: 'number', align: 'right' },
              { field: 'lastSeenAt', header: 'Last seen', type: 'datetime' },
              { field: 'worst', header: 'Most frequent error', value: (r) => r.errors[0]?.title, sortable: false },
            ]}
          />
        </>
      )}
      {open && (
        <DetailDrawer open title={screenName(open)} subtitle={open.app} onClose={() => setOpen(null)}>
          <Stack spacing={1.5}>
            {open.errors.map((e) => <OneError key={e.fingerprint} error={e} />)}
            {open.kinds > open.errors.length && <Typography variant="body2" color="text.secondary">{open.kinds - open.errors.length} more kinds of error. Logs has them all.</Typography>}
          </Stack>
        </DetailDrawer>
      )}
    </Stack>
  );
}
