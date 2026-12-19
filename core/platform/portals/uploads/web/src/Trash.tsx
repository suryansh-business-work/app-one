/** Deleted files of the library: look at them, restore them, or (admins) delete them for good. */
import { type BulkAction, type DataColumn, DataTable, type FetchRows, fileSize, formatDateTime, notifyError, notifySuccess, request, SectionHeader, withQuery } from '@dashapp/platform-ui';
import Stack from '@mui/material/Stack';
import { useCallback, useRef, useState } from 'react';
import { bulkText, libraryApi, nameOf, useLibrary, type BulkResult, type FilePage, type FileRow, type Names } from './api.ts';
import { FileDrawer } from './FileDrawer.tsx';
import { filesQuery } from './Files.tsx';
import { ReasonDialog } from './FormBits.tsx';

export function Trash({ title }: Readonly<{ title: string }>) {
  const { org, admin } = useLibrary();
  const [open, setOpen] = useState<string | null>(null);
  const [purging, setPurging] = useState<string[] | null>(null);
  const names = useRef<Names>({});
  const refetch = useRef<(() => void) | null>(null);
  const reload = () => refetch.current!();
  const fetchRows = useCallback<FetchRows<FileRow>>(async (q, signal) => {
    const page = await request<FilePage>(withQuery(libraryApi(org, '/files'), filesQuery({ view: 'trash', q: q.search, sort: q.sort, page: q.page, pageSize: q.pageSize })), { signal });
    names.current = { ...names.current, ...page.people };
    return page;
  }, [org]);
  const many = async (body: object, done: string) => {
    const result = await request<BulkResult>(libraryApi(org, '/bulk'), { method: 'POST', body });
    (result.failed.length ? notifyError : notifySuccess)(bulkText(done, result));
    reload();
  };

  const columns: DataColumn<FileRow>[] = [
    { field: 'name', header: 'Name', hideable: false, filterable: false, minWidth: 200 },
    { field: 'size', header: 'Size', type: 'number', filterable: false, render: (f) => fileSize(f.size) },
    { field: 'deletedBy', header: 'Deleted by', sortable: false, filterable: false, value: (f) => nameOf(names.current, f.deletedBy!) },
    { field: 'deletedAt', header: 'Deleted', type: 'datetime', filterable: false, render: (f) => formatDateTime(f.deletedAt!) },
    { field: 'deleteReason', header: 'Reason', sortable: false, filterable: false },
  ];
  const ids = (s: Parameters<BulkAction<FileRow>['run']>[0]) => (s as Extract<typeof s, { kind: 'rows' }>).ids;
  const actions: BulkAction<FileRow>[] = [
    { id: 'restore', label: 'Restore', scopes: ['rows'], run: (s) => many({ ids: ids(s), action: 'restore' }, 'Restored') },
    { id: 'purge', label: 'Delete for good', destructive: true, scopes: ['rows'], run: (s) => setPurging(ids(s)) },
  ];
  return (
    <Stack spacing={2}>
      <SectionHeader title={title} description="Deleted files wait here. They are deleted for good after the days set in the upload rules." />
      <DataTable<FileRow>
        tableId="uploads-trash"
        ariaLabel="Trash"
        columns={columns}
        fetchRows={fetchRows}
        refetchRef={refetch}
        getRowId={(f) => f.id}
        rowLabel={(f) => f.name}
        onRowClick={(f) => setOpen(f.id)}
        defaultSort={{ field: 'deletedAt', dir: 'desc' }}
        searchPlaceholder="Search the trash"
        savedViews={false}
        emptyText="The trash is empty."
        bulkActions={admin ? actions : actions.slice(0, 1)}
      />
      {open && <FileDrawer id={open} onClose={() => setOpen(null)} onOpen={setOpen} onChanged={reload} />}
      {purging && (
        <ReasonDialog
          title={`Delete ${purging.length} for good?`}
          description="The files and their older versions are gone. This cannot be undone."
          submitLabel="Delete for good"
          onClose={() => setPurging(null)}
          onSubmit={async (reason) => {
            await many({ ids: purging, action: 'purge', reason }, 'Deleted for good');
            setPurging(null);
          }}
        />
      )}
    </Stack>
  );
}
