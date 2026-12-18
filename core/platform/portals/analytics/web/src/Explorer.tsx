import { Card, DataTable, DetailDrawer, KeyValues, PanelSection, request, ScrollBox, useDebounced, usePortal, useApi, type DataColumn, type TableQuery } from '@dashapp/platform-ui';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useMemo, useRef, useState } from 'react';
import { analyticsApi, type EventDetailAnswer, type EventListAnswer, type ListedEvent } from './api.ts';
import { ExportButton } from './Exports.tsx';
import { describeEvent, formatDuration, KINDS, originLabel, personLabel, when } from './format.ts';
import { Profile } from './Person.tsx';
import { Loaded } from './Shared.tsx';

const COLUMNS = ([
  { field: 'at', header: 'When', type: 'datetime', hideable: false },
  { field: 'name', header: 'Event' },
  { field: 'what', header: 'What happened', value: describeEvent },
  { field: 'actor', header: 'Who', value: (e) => personLabel(e.actor) },
  { field: 'platform', header: 'Platform', value: (e) => e.platform || '—' },
  { field: 'screenName', header: 'Screen', value: (e) => e.screenName || '—' },
  { field: 'sessionId', header: 'Session', hidden: true },
] satisfies Array<DataColumn<ListedEvent>>).map((c): DataColumn<ListedEvent> => ({ ...c, sortable: false, filterable: false }));

const shown = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));

/** One event with everything it was sent with. */
function EventDrawer({ id, onClose, onPerson }: Readonly<{ id: string; onClose: () => void; onPerson: (actor: string) => void }>) {
  const { org } = usePortal();
  const state = useApi<EventDetailAnswer>(analyticsApi(org.slug, `event-list/${encodeURIComponent(id)}`));
  return (
    <DetailDrawer open onClose={onClose} title={state.data?.name ?? 'Event'} subtitle={state.data && describeEvent(state.data)}>
      <Loaded state={state}>
        {(e) => (
          <>
            <PanelSection title="Event">
              <KeyValues
                items={[
                  ['Happened', when(e.at)],
                  ['Received', when(e.receivedAt)],
                  ['Who', <Button key="who" size="small" color="inherit" sx={{ textTransform: 'none' }} onClick={() => onPerson(e.actor)}>{personLabel(e.actor)}</Button>],
                  ['Session', e.sessionId],
                  ['Source', e.sourceName],
                  ['Platform', `${e.platform} ${e.appVersion}`.trim()],
                  ['Device', originLabel('device', e.deviceType)],
                  ['System', e.osVersion],
                  ['Screen', e.screenName],
                  ['Screen before', e.previousScreen],
                  ['Page', e.path],
                  ['Page title', e.title],
                  ['Element', [e.elementName || e.elementText, e.elementId, e.elementType].filter(Boolean).join(' · ')],
                  ['Link', e.targetHref],
                  ['Time', formatDuration(e.durationMs)],
                ]}
              />
            </PanelSection>
            <PanelSection title="Properties">
              {Object.keys(e.properties).length === 0 ? (
                <Typography variant="body2" color="text.secondary">Sent without properties.</Typography>
              ) : (
                <ScrollBox label="Properties">
                  <Table size="small" aria-label="Properties">
                    <TableBody>
                      {Object.entries(e.properties).map(([key, value]) => (
                        <TableRow key={key}>
                          <TableCell component="th" scope="row">{key}</TableCell>
                          <TableCell sx={{ overflowWrap: 'anywhere' }}>{shown(value)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollBox>
              )}
            </PanelSection>
          </>
        )}
      </Loaded>
    </DetailDrawer>
  );
}

/** Every single event of the period, newest first: narrowed by name, kind, screen, element or person; one opens whole. */
export function Explorer({ query, name }: Readonly<{ query: string; name: string }>) {
  const { org } = usePortal();
  const [kind, setKind] = useState('');
  const [typed, setTyped] = useState({ screen: '', element: '', person: '' });
  const told = useDebounced(typed, 300);
  const [open, setOpen] = useState<string | null>(null);
  const [person, setPerson] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const reload = useRef<(() => void) | null>(null);
  const filters = useMemo(() => {
    const q = new URLSearchParams(query);
    for (const [key, value] of Object.entries({ name, kind: name ? '' : kind, ...told })) if (value.trim()) q.set(key, value.trim());
    return q.toString();
  }, [query, name, kind, told]);
  const fetchRows = useCallback(async (q: TableQuery, signal: AbortSignal) => {
    const d = await request<EventListAnswer>(`${analyticsApi(org.slug, 'event-list')}?${filters}&page=${q.page}&pageSize=${q.pageSize}`, { signal });
    setMore(d.more);
    return { rows: d.events, total: d.total };
  }, [org.slug, filters]);
  return (
    <Card title={name ? `Every ${name}` : 'Every event'} action={<ExportButton what="events" query={filters} />}>
      <DataTable<ListedEvent>
        tableId="analytics-events"
        ariaLabel="Events"
        columns={COLUMNS}
        fetchRows={fetchRows}
        getRowId={(e) => e.id}
        rowLabel={(e) => `${e.name} of ${when(e.at)}`}
        onRowClick={(e) => setOpen(e.id)}
        searchable={false}
        savedViews={false}
        exportFormats={[]}
        refetchRef={reload}
        emptyText="No event matches."
        toolbarActions={(
          <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
            {!name && (
              <TextField select size="small" label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} sx={{ minWidth: 130 }} slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}>
                {KINDS.map(([key, label]) => <MenuItem key={key} value={key}>{label}</MenuItem>)}
              </TextField>
            )}
            {(['screen', 'element', 'person'] as const).map((key) => (
              <TextField
                key={key}
                size="small"
                label={{ screen: 'On screen', element: 'Element id or name', person: 'Person id' }[key]}
                value={typed[key]}
                onChange={(e) => setTyped({ ...typed, [key]: e.target.value })}
                sx={{ width: 165 }}
              />
            ))}
          </Stack>
        )}
      />
      {more && <Typography variant="caption" color="text.secondary">There are more than this count says. Choose a shorter period to count them all.</Typography>}
      {open && <EventDrawer id={open} onClose={() => setOpen(null)} onPerson={(actor) => { setOpen(null); setPerson(actor); }} />}
      {person && <Profile actor={person} onClose={() => setPerson(null)} onDeleted={() => reload.current?.()} />}
    </Card>
  );
}
