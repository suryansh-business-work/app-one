import DeleteOutline from '@mui/icons-material/DeleteOutlineOutlined';
import RestoreFromTrash from '@mui/icons-material/RestoreFromTrashOutlined';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TablePagination from '@mui/material/TablePagination';
import TableRow from '@mui/material/TableRow';
import TableSortLabel from '@mui/material/TableSortLabel';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { t } from '../i18n/texts.ts';
import { isListField, isNumericField, recordTitle } from '../fields.ts';
import { formatDateTime, formatRelative } from '../format.ts';
import { PAGE_SIZES, type Field, type Module, type PortalRecord, type RecordPage, type SessionApp, type Sort } from '../types.ts';
import { OpenRow } from '../kit/OpenRow.tsx';
import { ScrollBox } from '../kit/ScrollBox.tsx';
import { FieldValue } from './FieldValue.tsx';
import { SourceChip } from './SourceChip.tsx';

type Props = Readonly<{
  module: Module; page: RecordPage; apps: readonly SessionApp[];
  sort: Sort; onSort: (sort: Sort) => void;
  onPage: (page: number, pageSize: number) => void;
  onOpen: (record: PortalRecord) => void; onDelete?: (record: PortalRecord) => void; onRestore?: (record: PortalRecord) => void;
  deleted: boolean;
}>;

/** Table columns: the title field first, then the other `list` fields (at most 7). */
export function tableColumns(module: Module): Field[] {
  const title = module.fields.find((field) => field.key === module.titleField);
  const rest = module.fields.filter((field) => field.list && field.key !== module.titleField);
  return (title ? [title, ...rest] : rest).slice(0, 7);
}

export const isSortable = (field: Field) => !isListField(field) && !['longtext', 'ref', 'file'].includes(field.type);

/** Clicking a header sorts by it ascending; clicking the sorted header flips the direction. */
export function nextSort(current: Sort, field: string): Sort {
  return { field, dir: current.field === field && current.dir === 'asc' ? 'desc' : 'asc' };
}

/** Server-paginated, sortable table. Rows open the edit dialog. */
export function RecordTable({ module, page, apps, sort, onSort, onPage, onOpen, onDelete, onRestore, deleted }: Props) {
  const columns = tableColumns(module);
  const header = (key: string, label: string, sortable: boolean, align: 'left' | 'right' = 'left') => (
    <TableCell key={key} align={align} sortDirection={sort.field === key ? sort.dir : false}>
      {sortable ? (
        <TableSortLabel active={sort.field === key} direction={sort.field === key ? sort.dir : 'asc'} onClick={() => onSort(nextSort(sort, key))}>{label}</TableSortLabel>
      ) : label}
    </TableCell>
  );
  const name = module.name.toLowerCase();

  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper', minWidth: 0 }}>
      <ScrollBox label={module.name} sx={{ position: 'relative' }}>
        <Table aria-label={module.name}>
          <TableHead>
            <TableRow>
              {columns.map((field) => header(field.key, field.label, isSortable(field), isNumericField(field) ? 'right' : 'left'))}
              {header('updatedAt', t('Updated'), true)}
              <TableCell align="right"><Box component="span" sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>{t('Actions')}</Box></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {page.items.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns.length + 2}>
                  <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                    {deleted ? t('No deleted {{name}}.', { name }) : t('No {{name}} yet. Create one with “New {{record}}”.', { name, record: module.singular.toLowerCase() })}
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {page.items.map((record) => (
              <OpenRow key={record.id} onOpen={deleted ? undefined : () => onOpen(record)} aria-label={deleted ? undefined : t('Open {{name}}', { name: recordTitle(module.titleField, record, module.singular) })}>
                {columns.map((field) => (
                  <TableCell key={field.key} align={isNumericField(field) ? 'right' : 'left'} sx={{ maxWidth: 260, ...(field.key === module.titleField && { minWidth: 160, fontWeight: 600 }) }}>
                    <FieldValue field={field} value={record.values[field.key]} link={record.refs?.[field.key]} />
                    {field.key === module.titleField && <SourceChip source={record.source} apps={apps} />}
                  </TableCell>
                ))}
                <TableCell sx={{ whiteSpace: 'nowrap', color: 'text.secondary' }}>
                  <Tooltip title={t('{{time}} by {{person}}', { time: formatDateTime(deleted && record.deletedAt ? record.deletedAt : record.updatedAt), person: record.updatedBy })} describeChild>
                    <span>{formatRelative(record.updatedAt)}</span>
                  </Tooltip>
                </TableCell>
                <TableCell align="right" onClick={(event) => event.stopPropagation()} sx={{ py: 0 }}>
                  {deleted
                    ? onRestore && <Tooltip title={t('Restore')}><IconButton aria-label={t('Restore {{record}}', { record: module.singular.toLowerCase() })} onClick={() => onRestore(record)}><RestoreFromTrash fontSize="small" /></IconButton></Tooltip>
                    : onDelete && <Tooltip title={t('Delete')}><IconButton aria-label={t('Delete {{record}}', { record: module.singular.toLowerCase() })} onClick={() => onDelete(record)}><DeleteOutline fontSize="small" /></IconButton></Tooltip>}
                </TableCell>
              </OpenRow>
            ))}
          </TableBody>
        </Table>
      </ScrollBox>
      <TablePagination
        component="div" count={page.total} page={Math.max(0, page.page - 1)} rowsPerPage={page.pageSize} rowsPerPageOptions={[...PAGE_SIZES]}
        onPageChange={(_, next) => onPage(next + 1, page.pageSize)} onRowsPerPageChange={(event) => onPage(1, Number(event.target.value))}
        sx={{ borderTop: 1, borderColor: 'divider', overflow: 'hidden' }}
      />
    </Box>
  );
}
