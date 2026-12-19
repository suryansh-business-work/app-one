import Close from '@mui/icons-material/Close';
import Search from '@mui/icons-material/Search';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import LinearProgress from '@mui/material/LinearProgress';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TablePagination from '@mui/material/TablePagination';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { t } from '../i18n/texts.ts';
import { listQuery, moduleApi, useApi, withQuery } from '../api.ts';
import { usePortal } from '../context.ts';
import { recordTitle } from '../fields.ts';
import { displayValue, formatDateTime, optionLabel } from '../format.ts';
import { useDebounced } from '../hooks.ts';
import { FieldValue } from '../records/FieldValue.tsx';
import { PAGE_SIZES, type Field, type Module, type PortalRecord, type RecordPage } from '../types.ts';
import { KeyValues, StatusChip, type Tone } from './display.tsx';
import { OpenRow } from './OpenRow.tsx';
import { ScrollBox } from './ScrollBox.tsx';

/** Pretty-prints JSON text for a code block; text that is not JSON shows as it is. */
export function prettyJson(text: string | null | undefined): string {
  if (!text) return '';
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

/** A labelled monospaced block (a stack trace, a request body), JSON pretty-printed. */
export function CodeBlock({ label, text }: Readonly<{ label: string; text: string }>) {
  const id = useId();
  return (
    <Box component="figure" aria-labelledby={id} sx={{ m: 0 }}>
      <Typography id={id} variant="caption" color="text.secondary" component="figcaption" sx={{ fontWeight: 600, mb: 0.5 }}>{label}</Typography>
      <ScrollBox component="pre" label={label} sx={{ m: 0, p: 1.25, borderRadius: 1, bgcolor: 'action.hover', fontSize: '0.8125rem', lineHeight: 1.6, maxHeight: 360, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
        {prettyJson(text)}
      </ScrollBox>
    </Box>
  );
}

const isEmpty = (value: unknown) => value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

/** Every filled value of a log record: short ones as label and value pairs, long text as code blocks. */
export function LogDetail({ module, record }: Readonly<{ module: Module; record: PortalRecord }>) {
  const filled = module.fields.filter((f) => !isEmpty(record.values[f.key]));
  const short = filled.filter((f) => f.type !== 'longtext');
  const long = filled.filter((f) => f.type === 'longtext');
  return (
    <Stack spacing={2}>
      <KeyValues
        items={[
          ...short.map((f): [string, ReactNode] => [f.label, <FieldValue key={f.key} field={f} value={record.values[f.key]} link={record.refs?.[f.key]} />]),
          [t('Logged'), formatDateTime(record.createdAt)],
          [t('Log id'), <Typography key="id" component="span" variant="body2" sx={{ fontFamily: 'monospace' }}>{record.id}</Typography>],
        ]}
      />
      {long.map((f) => <CodeBlock key={f.key} label={f.label} text={String(record.values[f.key])} />)}
    </Stack>
  );
}

/** Tabs over a select field: "All" first, then one per option (or the ones listed). */
export type LogTabs = { field: string; all?: string; options?: string[] };

type Props = Readonly<{
  module: Module;
  /** Filters always applied (`{ level: 'error' }`): the view is one slice of the module. */
  pinned?: Record<string, string>;
  tabs?: LogTabs;
  /** Select fields offered as filter menus. */
  filters?: string[];
  /** Field keys shown as columns; default the title field and the `list` fields (at most 7). */
  columns?: string[];
  /** The colour of a select value's chip. */
  tone?: (field: string, value: string) => Tone | undefined;
  /** Opens a row somewhere else (its own page); default a side panel with every value. */
  onOpen?: (record: PortalRecord) => void;
  /** More of the side panel, under the values (actions, a related view). */
  detailExtra?: (record: PortalRecord) => ReactNode;
  /**
   * Buttons at the end of each row (edit, sign, switch off). A press on one never opens the row. Name the record in each
   * button's `aria-label` ("Edit Vendor NDA"), as the same words stand in every row.
   */
  rowActions?: (record: PortalRecord) => ReactNode;
  /** Buttons at the right of the search box. */
  actions?: ReactNode;
  /** Changing it reloads the list (after an import). */
  reloadKey?: number;
  empty?: string;
}>;

function defaultColumns(module: Module): Field[] {
  const title = module.fields.find((f) => f.key === module.titleField);
  const rest = module.fields.filter((f) => f.list && f.key !== module.titleField);
  return (title ? [title, ...rest] : rest).slice(0, 7);
}

/**
 * A read-mostly log of one module: search, tabs over a status-like field, filter menus, newest first, paged, and a
 * side panel with every value of the row (long text as code). For audit and delivery logs that are read, not edited.
 */
export function LogView({ module, pinned = {}, tabs, filters = [], columns, tone, onOpen, detailExtra, rowActions, actions, reloadKey = 0, empty = t('Nothing logged yet.') }: Props) {
  const { org } = usePortal();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('');
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [paging, setPaging] = useState({ page: 1, pageSize: 25 });
  const [open, setOpen] = useState<PortalRecord | null>(null);
  const search = useDebounced(query, 300);
  const fields = columns ? columns.map((k) => module.fields.find((f) => f.key === k)).filter((f): f is Field => Boolean(f)) : defaultColumns(module);
  const tabField = tabs ? module.fields.find((f) => f.key === tabs.field) : undefined;
  const tabOptions = tabField?.options?.filter((o) => !tabs?.options || tabs.options.includes(o.value)) ?? [];
  const all = { ...chosen, ...(tabField && tab ? { [tabField.key]: tab } : {}), ...pinned };
  const path = withQuery(moduleApi(org.slug, module.id), listQuery({ q: search, filters: all, sort: module.defaultSort, page: paging.page, pageSize: paging.pageSize }));
  const list = useApi<RecordPage>(path);
  const { reload } = list;
  useEffect(() => { if (reloadKey) reload(); }, [reloadKey, reload]);
  const firstPage = () => setPaging((p) => ({ ...p, page: 1 }));
  useEffect(() => setPaging((p) => ({ ...p, page: 1 })), [search]);

  const cell = (f: Field, record: PortalRecord) => {
    const value = record.values[f.key];
    if (f.type === 'select' && typeof value === 'string' && value) return <StatusChip label={optionLabel(f, value)} tone={tone?.(f.key, value) ?? 'neutral'} />;
    if (f.key === module.titleField) return <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{displayValue(f, value)}</Typography>;
    return <FieldValue field={f} value={value} link={record.refs?.[f.key]} />;
  };
  const data = list.data;
  const items = data?.items ?? [];

  return (
    <Stack spacing={1.5}>
      {tabField && (
        <Tabs value={tab} onChange={(_, v: string) => { setTab(v); firstPage(); }} variant="scrollable" allowScrollButtonsMobile aria-label={tabField.label}>
          <Tab value="" label={tabs?.all ?? t('All')} />
          {tabOptions.map((o) => <Tab key={o.value} value={o.value} label={o.label} />)}
        </Tabs>
      )}
      <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
        <TextField
          size="small" placeholder={t('Search {{name}}', { name: module.name.toLowerCase() })} value={query} onChange={(e) => setQuery(e.target.value)}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><Search fontSize="small" /></InputAdornment> }, htmlInput: { 'aria-label': t('Search') } }}
          sx={{ minWidth: 220, flexGrow: 1, maxWidth: 420 }}
        />
        {filters.map((key) => {
          const f = module.fields.find((x) => x.key === key);
          if (!f?.options) return null;
          return (
            <TextField
              key={key} select size="small" label={f.label} value={chosen[key] ?? ''} sx={{ minWidth: 150 }}
              onChange={(e) => { setChosen((c) => ({ ...c, [key]: e.target.value })); firstPage(); }}
            >
              <MenuItem value="">{t('Any')}</MenuItem>
              {f.options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>)}
            </TextField>
          );
        })}
        <Box sx={{ flexGrow: 1 }} />
        {actions}
      </Stack>
      {list.loading && <LinearProgress aria-label={t('Loading')} />}
      {list.error && <Alert severity="error" action={<Button color="inherit" onClick={list.reload}>{t('Retry')}</Button>}>{list.error.message}</Alert>}
      {!list.loading && !list.error && items.length === 0 && <Typography color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>{empty}</Typography>}
      {data && items.length > 0 && (
        <Box>
          <ScrollBox label={module.name}><Table size="small" aria-label={module.name}>
            <TableHead>
              <TableRow>
                {fields.map((f) => <TableCell key={f.key}>{f.label}</TableCell>)}
                {rowActions && <TableCell align="right">{t('Actions')}</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((r) => (
                <OpenRow key={r.id} onOpen={() => (onOpen ? onOpen(r) : setOpen(r))}>
                  {fields.map((f) => <TableCell key={f.key} sx={{ maxWidth: 360 }}>{cell(f, r)}</TableCell>)}
                  {rowActions && (
                    <TableCell align="right" onClick={(e) => e.stopPropagation()} sx={{ cursor: 'default', whiteSpace: 'nowrap' }}>{rowActions(r)}</TableCell>
                  )}
                </OpenRow>
              ))}
            </TableBody>
          </Table></ScrollBox>
          <TablePagination
            component="div" count={data.total} page={paging.page - 1} rowsPerPage={paging.pageSize} rowsPerPageOptions={[...PAGE_SIZES]}
            onPageChange={(_, page) => setPaging((p) => ({ ...p, page: page + 1 }))}
            onRowsPerPageChange={(e) => setPaging({ page: 1, pageSize: Number(e.target.value) })}
          />
        </Box>
      )}
      <Drawer anchor="right" open={open !== null} onClose={() => setOpen(null)} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 560 }, p: 2 } } }}>
        {open && (
          <Stack spacing={2} role="region" aria-label={t('{{record}} details', { record: module.singular })}>
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
              <Typography variant="h2" sx={{ flexGrow: 1, overflowWrap: 'anywhere' }}>{recordTitle(module.titleField, open, module.singular)}</Typography>
              <IconButton aria-label={t('Close')} onClick={() => setOpen(null)}><Close /></IconButton>
            </Stack>
            <LogDetail module={module} record={open} />
            {detailExtra?.(open)}
          </Stack>
        )}
      </Drawer>
    </Stack>
  );
}
