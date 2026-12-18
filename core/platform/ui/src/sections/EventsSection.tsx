import ExpandMore from '@mui/icons-material/ExpandMore';
import Search from '@mui/icons-material/Search';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Collapse from '@mui/material/Collapse';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import LinearProgress from '@mui/material/LinearProgress';
import MenuItem from '@mui/material/MenuItem';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TablePagination from '@mui/material/TablePagination';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { Fragment, useState } from 'react';
import { t } from '../i18n/texts.ts';
import { eventsQuery, orgApi, useApi, withQuery } from '../api.ts';
import { usePortal } from '../context.ts';
import { formatDateTime, formatRelative } from '../format.ts';
import { tokens } from '../theme.ts';
import { PAGE_SIZES, type EventPage, type EventRow } from '../types.ts';
import { useDebounced } from '../hooks.ts';
import { ScrollBox } from '../kit/ScrollBox.tsx';
import { SectionHeader } from './SectionHeader.tsx';


function EventItem({ event, sourceName }: Readonly<{ event: EventRow; sourceName: string }>) {
  const [open, setOpen] = useState(false);
  return (
    <Fragment>
      <TableRow hover onClick={() => setOpen(!open)} sx={{ cursor: 'pointer', '& > td': { borderBottom: open ? 0 : undefined } }}>
        <TableCell sx={{ width: 32, pr: 0 }}>
          <IconButton aria-label={open ? t('Hide details') : t('Show details')} aria-expanded={open} sx={{ transform: open ? 'rotate(180deg)' : undefined }}>
            <ExpandMore fontSize="small" />
          </IconButton>
        </TableCell>
        <TableCell sx={{ whiteSpace: 'nowrap', color: 'text.secondary' }}>
          <Tooltip title={formatDateTime(event.occurredAt)} describeChild><span>{formatRelative(event.occurredAt)}</span></Tooltip>
        </TableCell>
        <TableCell sx={{ minWidth: 160 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{event.title || event.type}</Typography>
          <Typography variant="caption" sx={{ fontFamily: tokens.mono }}>{event.type}</Typography>
        </TableCell>
        <TableCell><Chip variant="outlined" label={sourceName} /></TableCell>
        <TableCell sx={{ wordBreak: 'break-all' }}>{event.actor}</TableCell>
      </TableRow>
      <TableRow>
        <TableCell colSpan={5} sx={{ py: 0, ...(open ? {} : { borderBottom: 0 }) }}>
          <Collapse in={open} unmountOnExit>
            <ScrollBox component="pre" label={t('Details')} sx={{ m: 0, mb: 1, p: 1.5, bgcolor: tokens.raised, borderRadius: 1, fontFamily: tokens.mono, fontSize: '0.8125rem', lineHeight: 1.6, maxHeight: 360 }}>
              {JSON.stringify(event.data, null, 2)}
            </ScrollBox>
          </Collapse>
        </TableCell>
      </TableRow>
    </Fragment>
  );
}

/** Logs: every event from every portal, newest first, with search and type and source filters. */
export function EventsSection({ title }: Readonly<{ title: string }>) {
  const { org, session } = usePortal();
  const [query, setQuery] = useState('');
  const [type, setType] = useState('');
  const [source, setSource] = useState('');
  const [paging, setPaging] = useState({ page: 1, pageSize: 25 });
  const q = useDebounced(query, 300);
  const debouncedType = useDebounced(type, 300);
  const { data, error, loading, reload } = useApi<EventPage>(withQuery(`${orgApi(org.slug)}/events`, eventsQuery({ q, type: debouncedType, source, ...paging })));
  const sources = [{ id: 'superadmin', name: session.superadmin.name || t('Super-admin') }, ...session.apps.map((app) => ({ id: app.id, name: t(app.name) }))];
  const sourceName = (id: string) => sources.find((s) => s.id === id)?.name ?? id;
  const firstPage = () => setPaging((current) => ({ ...current, page: 1 }));

  return (
    <Stack spacing={1.5}>
      <SectionHeader title={title} description={t('Every change in every portal of {{org}}, newest first.', { org: org.name })} />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
        <TextField
          placeholder={t('Search events')} value={query} onChange={(event) => { setQuery(event.target.value); firstPage(); }} sx={{ width: { xs: '100%', sm: 220 } }}
          slotProps={{ htmlInput: { 'aria-label': t('Search events') }, input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> } }}
        />
        <TextField label={t('Type')} placeholder="crm.deals.updated" value={type} onChange={(event) => { setType(event.target.value); firstPage(); }} sx={{ width: 200 }} />
        <TextField select label={t('Source')} value={source} onChange={(event) => { setSource(event.target.value); firstPage(); }} sx={{ minWidth: 140 }}>
          <MenuItem value="">{t('All')}</MenuItem>
          {sources.map((s) => <MenuItem key={s.id} value={s.id}>{s.name}</MenuItem>)}
        </TextField>
      </Stack>
      {error && <Alert severity="error" action={<Button color="inherit" onClick={reload}>{t('Retry')}</Button>}>{error.message}</Alert>}
      {loading && data && <LinearProgress aria-label={t('Loading events')} sx={{ height: 2 }} />}
      {!data && !error && <Skeleton variant="rounded" height={280} />}
      {data && (
        <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper', minWidth: 0 }}>
          <Box sx={{ overflowX: 'auto' }}>
            <Table aria-label={t('Events')}>
              <TableHead>
                <TableRow><TableCell /><TableCell>{t('When')}</TableCell><TableCell>{t('Event')}</TableCell><TableCell>{t('Source')}</TableCell><TableCell>{t('By')}</TableCell></TableRow>
              </TableHead>
              <TableBody>
                {data.items.length === 0 && (
                  <TableRow><TableCell colSpan={5}><Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>{t('No events match.')}</Typography></TableCell></TableRow>
                )}
                {data.items.map((event) => <EventItem key={event.id} event={event} sourceName={sourceName(event.source)} />)}
              </TableBody>
            </Table>
          </Box>
          <TablePagination
            component="div" count={data.total} page={Math.max(0, data.page - 1)} rowsPerPage={data.pageSize} rowsPerPageOptions={[...PAGE_SIZES]}
            onPageChange={(_, next) => setPaging({ page: next + 1, pageSize: data.pageSize })}
            onRowsPerPageChange={(event) => setPaging({ page: 1, pageSize: Number(event.target.value) })}
            sx={{ borderTop: 1, borderColor: 'divider', overflow: 'hidden' }}
          />
        </Box>
      )}
    </Stack>
  );
}
