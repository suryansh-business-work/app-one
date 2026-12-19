/** Every file of the organization: folders and the other portals on the left, and the files as a table or as pictures, with search and filters. */
import {
  type BulkAction, type DataColumn, DataTable, type FetchRows, fileSize, FormDialog, formatDateTime, notifyError, notifySuccess, Problem, request,
  SectionHeader, sectionPath, StaffPicker, StatusChip, useApi, useDebounced, useParam, withQuery,
} from '@dashapp/platform-ui';
import GridView from '@mui/icons-material/GridView';
import TableRows from '@mui/icons-material/TableRows';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Chip from '@mui/material/Chip';
import Pagination from '@mui/material/Pagination';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useCallback, useMemo, useRef, useState, type RefObject } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import {
  bulkText, kindLabel, KINDS, LIBRARY, libraryApi, nameOf, portalName, PRIVATE_FIELDS, sidesOf, sourceLabel, SOURCES, useLibrary, VISIBILITIES, visibilityLabel,
  type BulkResult, type FilePage, type FileRow, type Folders, type Names, type Visibility,
} from './api.ts';
import { FileDrawer } from './FileDrawer.tsx';
import { FolderTree, type Spot } from './FolderTree.tsx';
import { DaysField, FolderSelect, readDays, ReasonDialog, Select, Thumb, VisibilitySelect } from './FormBits.tsx';

const MB = 1024 * 1024;
const GRID_SIZE = 24;
const NO_FOLDERS: Folders = { items: [], top: 0, portals: [] };
const SIZES = [
  { value: '', label: 'Any size', min: 0, max: 0 },
  { value: 's', label: 'Up to 1 MB', min: 0, max: MB },
  { value: 'm', label: '1 to 10 MB', min: MB, max: 10 * MB },
  { value: 'l', label: '10 to 50 MB', min: 10 * MB, max: 50 * MB },
  { value: 'x', label: 'Over 50 MB', min: 50 * MB, max: 0 },
];
type Filters = { kind: string; portal: string; module: string; source: string; link: string; visibility: string; size: string; from: string; to: string; person: string };
const NO_FILTERS: Filters = { kind: '', portal: '', module: '', source: '', link: '', visibility: '', size: '', from: '', to: '', person: '' };

/** The query string of one page of files. */
export function filesQuery(f: Partial<Filters> & { folder?: string; q?: string; view?: string; sort?: { field: string; dir: string } | null; page: number; pageSize: number }): string {
  const size = SIZES.find((s) => s.value === f.size);
  const all: Record<string, string | number | undefined> = {
    view: f.view, folder: f.folder, q: f.q, kind: f.kind, portal: f.portal, module: f.module, source: f.source, link: f.link, visibility: f.visibility, person: f.person, minSize: size?.min, maxSize: size?.max, from: f.from, to: f.to,
    sort: f.sort?.field, dir: f.sort?.dir, page: f.page, pageSize: f.pageSize,
  };
  return new URLSearchParams(Object.entries(all).filter(([, v]) => v).map(([k, v]) => [k, String(v)])).toString();
}

type Asked = { what: 'move' | 'share' | 'delete'; ids: string[] };

function BulkDialog({ asked, folders, onClose, onDone }: Readonly<{ asked: Asked; folders: Folders; onClose: () => void; onDone: () => void }>) {
  const { org } = useLibrary();
  const [folder, setFolder] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('team');
  const [days, setDays] = useState('30');
  const [problem, setProblem] = useState('');
  const count = `${asked.ids.length} ${asked.ids.length === 1 ? 'file' : 'files'}`;
  const run = async (action: object, done: string) => {
    const result = await request<BulkResult>(libraryApi(org, '/bulk'), { method: 'POST', body: { ids: asked.ids, ...action } });
    (result.failed.length ? notifyError : notifySuccess)(bulkText(done, result));
    onDone();
  };
  if (asked.what === 'delete') {
    return <ReasonDialog title={`Move ${count} to the trash?`} description="They can be restored until the trash is emptied. Files of other portals are not deleted here." submitLabel="Delete" onClose={onClose} onSubmit={(reason) => run({ action: 'delete', reason }, 'Deleted')} />;
  }
  const move = asked.what === 'move';
  const save = async () => {
    if (move) return run({ action: 'move', folder: folder || null }, 'Moved');
    if (visibility !== 'public') return run({ action: 'share', visibility }, 'Changed');
    const read = readDays(days);
    setProblem(read.problem);
    if (!read.problem) await run({ action: 'share', visibility, days: read.days }, 'Changed');
  };
  return (
    <FormDialog title={move ? `Move ${count}` : `Who can see ${count}`} submitLabel={move ? 'Move' : 'Save'} maxWidth="xs" onClose={onClose} onSubmit={save}>
      {move ? <FolderSelect folders={folders.items} value={folder} onChange={setFolder} /> : <VisibilitySelect value={visibility} onChange={setVisibility} />}
      {!move && visibility === 'public' && <DaysField value={days} onChange={setDays} problem={problem} hint="From today. After that only the team sees them." />}
    </FormDialog>
  );
}

function Grid({ query, onOpen, refetch }: Readonly<{ query: Filters & { folder: string }; onOpen: (id: string) => void; refetch: RefObject<(() => void) | null> }>) {
  const { org, session } = useLibrary();
  const [search, setSearch] = useState('');
  const q = useDebounced(search, 300);
  const key = JSON.stringify([query, q]);
  const [at, setAt] = useState({ key, page: 1 });
  const page = at.key === key ? at.page : 1;
  const files = useApi<FilePage>(withQuery(libraryApi(org, '/files'), filesQuery({ ...query, q, sort: { field: 'createdAt', dir: 'desc' }, page, pageSize: GRID_SIZE })));
  const rows = files.data?.rows ?? [];
  refetch.current = files.reload;
  return (
    <Stack spacing={1.5}>
      <TextField size="small" label="Search files" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ maxWidth: 320 }} />
      {files.error && <Problem error={files.error} retry={files.reload} />}
      <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
        {rows.map((f) => (
          <Paper key={f.id} variant="outlined" component={ButtonBase} onClick={() => onOpen(f.id)} aria-label={`Open ${f.name}`} sx={{ display: 'block', p: 1, textAlign: 'left' }}>
            <Thumb file={f} size="100%" />
            <Typography variant="body2" noWrap sx={{ mt: 0.5 }}>{f.name}</Typography>
            <Typography variant="caption" color="text.secondary" noWrap component="div">{fileSize(f.size)}, {portalName(session, f.portal)}</Typography>
          </Paper>
        ))}
      </Box>
      {files.data && rows.length === 0 && <Typography color="text.secondary">No files match.</Typography>}
      {files.data && files.data.total > GRID_SIZE && <Pagination count={Math.ceil(files.data.total / GRID_SIZE)} page={page} onChange={(_, n) => setAt({ key, page: n })} />}
    </Stack>
  );
}

export function Files({ title }: Readonly<{ title: string }>) {
  const { org, session } = useLibrary();
  // Other pages open this one on a file, in a folder or with a filter: `?file=…`, `?folder=…`, `?portal=crm`.
  const [params] = useSearchParams();
  const [folderId, setFolder] = useParam('folder');
  const folder = folderId ?? '';
  const [filters, setFilters] = useState<Filters>(() => Object.fromEntries(Object.keys(NO_FILTERS).map((k) => [k, params.get(k) ?? ''])) as Filters);
  const [view, setView] = useState<'table' | 'grid'>('table');
  const [open, setOpen] = useParam('file');
  const [asked, setAsked] = useState<Asked | null>(null);
  const names = useRef<Names>({});
  const refetch = useRef<(() => void) | null>(null);
  const folders = useApi<Folders>(libraryApi(org, '/folders'));
  const tree = folders.data ?? NO_FOLDERS;
  const set = (change: Partial<Filters>) => setFilters((f) => ({ ...f, ...change }));
  const query = useMemo(() => ({ ...filters, folder }), [filters, folder]);
  const spot: Spot = { portal: filters.portal === LIBRARY ? '' : filters.portal, module: filters.module };
  // Folders are the library's: the files of another portal are in none of them.
  const toPortal = ({ portal, module }: Spot) => {
    set({ portal, module });
    if (portal && portal !== LIBRARY) setFolder(null);
  };
  const toFolder = (id: string) => {
    set({ portal: '', module: '' });
    setFolder(id || null);
  };

  const changed = () => {
    folders.reload();
    refetch.current!();
  };
  const fetchRows = useCallback<FetchRows<FileRow>>(async (q, signal) => {
    const page = await request<FilePage>(withQuery(libraryApi(org, '/files'), filesQuery({ ...Object.fromEntries(q.filters.map((f) => [f.field, f.value])), q: q.search, sort: q.sort, page: q.page, pageSize: q.pageSize })), { signal });
    names.current = { ...names.current, ...page.people };
    return page;
  }, [org]);

  const columns = useMemo<DataColumn<FileRow>[]>(() => [
    {
      field: 'name', header: 'Name', hideable: false, filterable: false, minWidth: 220,
      render: (f) => (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Thumb file={f} size={32} />
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="body2" noWrap>{f.name}</Typography>
            <Typography variant="caption" color="text.secondary">{f.folderPath}</Typography>
          </Box>
        </Stack>
      ),
    },
    { field: 'kind', header: 'Type', filterable: false, value: (f) => kindLabel(f.kind) },
    { field: 'size', header: 'Size', type: 'number', filterable: false, render: (f) => fileSize(f.size) },
    { field: 'sides', header: 'Width and height', sortable: false, filterable: false, hidden: true, value: sidesOf },
    { field: 'portal', header: 'Portal', filterable: false, value: (f) => portalName(session, f.portal), render: (f) => <StatusChip label={portalName(session, f.portal)} tone={f.portal === LIBRARY ? 'info' : 'neutral'} /> },
    { field: 'source', header: 'How it came', sortable: false, filterable: false, hidden: true, value: (f) => sourceLabel(f.source) },
    { field: 'visibility', header: 'Who can see it', sortable: false, filterable: false, hidden: true, value: (f) => visibilityLabel(f.visibility) },
    { field: 'owner', header: 'Uploaded by', filterable: false, value: (f) => nameOf(names.current, f.owner) },
    { field: 'createdAt', header: 'Uploaded', type: 'datetime', filterable: false, render: (f) => formatDateTime(f.createdAt) },
  ], [session]);

  const bulk = (what: Asked['what'], label: string): BulkAction<FileRow> => ({
    id: what, label, scopes: ['rows'], destructive: what === 'delete',
    run: (s) => setAsked({ what, ids: (s as Extract<typeof s, { kind: 'rows' }>).ids }),
  });
  const filtered = Object.values(filters).some(Boolean);

  return (
    <Stack spacing={2}>
      <SectionHeader
        title={title}
        description="The organization’s library, and the files people put into the other portals."
        actions={(
          <>
            <ToggleButtonGroup size="small" exclusive value={view} onChange={(_, v: 'table' | 'grid' | null) => setView(v ?? view)} aria-label="Show as">
              <ToggleButton value="table" aria-label="Table"><TableRows fontSize="small" /></ToggleButton>
              <ToggleButton value="grid" aria-label="Pictures"><GridView fontSize="small" /></ToggleButton>
            </ToggleButtonGroup>
            <Button variant="contained" component={RouterLink} to={sectionPath(org, 'upload')}>Upload files</Button>
          </>
        )}
      />
      <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, alignItems: 'flex-start' }}>
        <Select label="Type" minWidth={130} value={filters.kind} onChange={(kind) => set({ kind })} choices={[{ value: '', label: 'Any type' }, ...KINDS]} />
        <Select label="Portal" minWidth={140} value={filters.portal} onChange={(portal) => toPortal({ portal, module: '' })} choices={[{ value: '', label: 'Any portal' }, { value: LIBRARY, label: 'Library' }, ...session.apps.filter((a) => a.id !== LIBRARY).map((a) => ({ value: a.id, label: a.name }))]} />
        <Select label="Size" minWidth={130} value={filters.size} onChange={(size) => set({ size })} choices={SIZES} />
        <Select label="Who can see it" minWidth={140} value={filters.visibility} onChange={(visibility) => set({ visibility })} choices={[{ value: '', label: 'Anyone' }, ...VISIBILITIES]} />
        <Select label="How it came" minWidth={160} value={filters.source} onChange={(source) => set({ source })} choices={[{ value: '', label: 'Any way' }, ...SOURCES]} />
        <Box sx={{ width: 200 }}><StaffPicker label="Uploaded by" value={filters.person || null} onChange={(m) => set({ person: m?.email ?? '' })} /></Box>
        <TextField type="date" size="small" label="From" value={filters.from} onChange={(e) => set({ from: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
        <TextField type="date" size="small" label="To" value={filters.to} onChange={(e) => set({ to: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
        {filters.link && <Chip label="Sent through one upload link" onDelete={() => set({ link: '' })} />}
        {filtered && <Button color="inherit" onClick={() => setFilters(NO_FILTERS)}>Clear filters</Button>}
      </Stack>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
        <Box sx={{ width: { md: 230 }, flexShrink: 0 }}>
          {folders.error ? <Problem error={folders.error} retry={folders.reload} /> : <FolderTree folders={tree} value={folder} onPick={toFolder} spot={spot} onSpot={toPortal} onChanged={changed} />}
        </Box>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          {view === 'grid'
            ? <Grid query={query} refetch={refetch} onOpen={setOpen} />
            : (
              <DataTable<FileRow>
                tableId="uploads-files"
                ariaLabel="Files"
                columns={columns}
                fetchRows={fetchRows}
                externalFilters={Object.entries(query).map(([field, value]) => ({ field, op: 'eq', value }))}
                refetchRef={refetch}
                getRowId={(f) => f.id}
                rowLabel={(f) => f.name}
                onRowClick={(f) => setOpen(f.id)}
                defaultSort={{ field: 'createdAt', dir: 'desc' }}
                searchPlaceholder="Search files"
                savedViews={false}
                emptyText="No files match."
                bulkActions={[bulk('move', 'Move'), bulk('share', 'Who can see'), bulk('delete', 'Delete')]}
              />
            )}
        </Box>
      </Stack>
      <Typography variant="caption" color="text.secondary">{PRIVATE_FIELDS}</Typography>
      {open && <FileDrawer id={open} onClose={() => setOpen(null)} onOpen={setOpen} onChanged={changed} />}
      {asked && <BulkDialog asked={asked} folders={tree} onClose={() => setAsked(null)} onDone={() => { setAsked(null); changed(); }} />}
    </Stack>
  );
}
