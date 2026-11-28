import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import RestoreFromTrash from '@mui/icons-material/RestoreFromTrashOutlined';
import { Box, IconButton, Table, TableBody, TableCell, TableHead, TablePagination, TableRow, TableSortLabel, Tooltip, Typography } from '@mui/material';
import { isArrayField, type ModuleDef } from '../../../server/portals/types.ts';
import { formatRelative } from '../../dates.tsx';
import type { RecordPage, RecordView } from './api.ts';
import { FieldValue } from './FieldValue.tsx';

export type Sort = { field: string; dir: 'asc' | 'desc' };
type Props = Readonly<{
  module: ModuleDef; page: RecordPage; sort: Sort; onSort: (sort: Sort) => void;
  onPage: (page: number, pageSize: number) => void; onOpen: (record: RecordView) => void;
  onDelete: (record: RecordView) => void; onRestore: (record: RecordView) => void; deleted: boolean;
}>;

/** Server-paginated, sortable table of a module's list fields. Rows open the edit dialog. */
export function RecordTable({ module, page, sort, onSort, onPage, onOpen, onDelete, onRestore, deleted }: Props) {
  const columns = module.fields.filter((field) => field.list).slice(0, 7);
  const sortable = (key: string) => columns.some((field) => field.key === key && !isArrayField(field) && field.type !== 'secret' && field.type !== 'longtext') || key === 'updatedAt';
  const header = (key: string, label: string, align: 'left' | 'right' = 'left') => (
    <TableCell key={key} align={align} sortDirection={sort.field === key ? sort.dir : false}>
      {sortable(key) ? (
        <TableSortLabel active={sort.field === key} direction={sort.field === key ? sort.dir : 'asc'} onClick={() => onSort({ field: key, dir: sort.field === key && sort.dir === 'asc' ? 'desc' : 'asc' })}>{label}</TableSortLabel>
      ) : label}
    </TableCell>
  );

  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
      <Box sx={{ overflowX: 'auto' }}>
        <Table stickyHeader>
          <TableHead>
            <TableRow>
              {columns.map((field) => header(field.key, field.label, field.type === 'number' || field.type === 'currency' ? 'right' : 'left'))}
              {header('updatedAt', 'Updated')}
              <TableCell align="right" aria-label="Actions" />
            </TableRow>
          </TableHead>
          <TableBody>
            {page.items.length === 0 && (
              <TableRow><TableCell colSpan={columns.length + 2}><Typography color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>{deleted ? `No deleted ${module.name.toLowerCase()}.` : `No ${module.name.toLowerCase()} match. Create one with “New ${module.singular.toLowerCase()}”.`}</Typography></TableCell></TableRow>
            )}
            {page.items.map((record) => (
              <TableRow key={record.id} hover sx={{ cursor: deleted ? 'default' : 'pointer' }} onClick={() => !deleted && onOpen(record)}>
                {columns.map((field) => (
                  <TableCell key={field.key} align={field.type === 'number' || field.type === 'currency' ? 'right' : 'left'} sx={{ maxWidth: 260 }}>
                    <FieldValue field={field} value={record.values[field.key]} />
                  </TableCell>
                ))}
                <TableCell sx={{ whiteSpace: 'nowrap' }}><Tooltip title={record.updatedBy}><span>{formatRelative(record.updatedAt)}</span></Tooltip></TableCell>
                <TableCell align="right" onClick={(event) => event.stopPropagation()}>
                  {deleted
                    ? <Tooltip title="Restore"><IconButton aria-label={`Restore ${module.singular}`} onClick={() => onRestore(record)}><RestoreFromTrash fontSize="small" /></IconButton></Tooltip>
                    : <Tooltip title="Delete"><IconButton aria-label={`Delete ${module.singular}`} onClick={() => onDelete(record)}><DeleteOutline fontSize="small" /></IconButton></Tooltip>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
      <TablePagination
        component="div" count={page.total} page={page.page - 1} rowsPerPage={page.pageSize} rowsPerPageOptions={[10, 25, 50, 100]}
        onPageChange={(_, next) => onPage(next + 1, page.pageSize)} onRowsPerPageChange={(event) => onPage(1, Number(event.target.value))}
      />
    </Box>
  );
}
