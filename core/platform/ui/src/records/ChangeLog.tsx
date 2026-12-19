import History from '@mui/icons-material/HistoryOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import MenuItem from '@mui/material/MenuItem';
import Pagination from '@mui/material/Pagination';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { orgApi, useApi, withQuery } from '../api.ts';
import { usePortal } from '../context.ts';
import { displayValue, formatDateTime } from '../format.ts';
import { useDebounced } from '../hooks.ts';
import { msg, t } from '../i18n/texts.ts';
import { Loading, Problem, StatusChip, type Tone } from '../kit/display.tsx';
import { DetailDrawer } from '../layout/SideDrawer.tsx';
import { hiddenText } from '../theme.ts';
import type { Module } from '../types.ts';

/** `GET /api/o/:org/changes/:module` (core/platform/README.md, "Change log"). */
export type FieldChange = { field: string; old?: unknown; new?: unknown; hidden?: boolean };
export type RecordChange = { id: string; record: string; title: string; action: 'created' | 'updated' | 'deleted' | 'restored'; by: string; at: string; fields: FieldChange[] };
type ChangesPage = { items: RecordChange[]; total: number; page: number; pageSize: number };

const ACTIONS: Record<RecordChange['action'], { label: string; tone: Tone }> = {
  created: { label: msg('Created'), tone: 'good' }, updated: { label: msg('Changed'), tone: 'info' },
  deleted: { label: msg('Deleted'), tone: 'bad' }, restored: { label: msg('Restored'), tone: 'warn' },
};
const PAGE = 25;

/** A value as the log has it: choices by their name, a link to another record only as "a record". */
function Shown({ module, change, of }: Readonly<{ module: Module; change: FieldChange; of: 'old' | 'new' }>) {
  const field = module.fields.find((f) => f.key === change.field);
  const value = change[of];
  const empty = value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
  if (empty) return <Box component="span" sx={{ color: 'text.secondary' }}>{t('empty')}</Box>;
  if (field?.type === 'ref') return t('a record');
  return <Box component="span" sx={{ overflowWrap: 'anywhere' }}>{field ? displayValue(field, value) : String(value)}</Box>;
}

function Change({ module, change }: Readonly<{ module: Module; change: RecordChange }>) {
  const action = ACTIONS[change.action];
  return (
    <Box component="li" sx={{ py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
      <Stack direction="row" sx={{ gap: 1, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <StatusChip label={t(action.label)} tone={action.tone} />
        <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{change.title || module.singular}</Typography>
      </Stack>
      <Typography variant="caption" component="p" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{t('{{time}} by {{person}}', { time: formatDateTime(change.at), person: change.by })}</Typography>
      {change.fields.length > 0 && (
        <Box component="dl" sx={{ m: 0, mt: 0.75, fontSize: 14 }}>
          {change.fields.map((one) => (
            <Box key={one.field} sx={{ mb: 0.5 }}>
              <Box component="dt" sx={{ fontWeight: 600 }}>{module.fields.find((f) => f.key === one.field)?.label ?? one.field}</Box>
              <Box component="dd" sx={{ m: 0 }}>
                {one.hidden
                  ? t('Changed. The values are private.')
                  : <><Shown module={module} change={one} of="old" /> <span aria-hidden>→</span><Box component="span" sx={hiddenText}>{t('became')}</Box> <Shown module={module} change={one} of="new" /></>}
              </Box>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}

type DrawerProps = Readonly<{
  module: Module;
  /** The query of the list on screen (`q`, `f.<field>`, `deleted`): only the changes of the records it shows. */
  view?: string;
  /** Only this record's changes. */
  record?: string;
  onClose: () => void;
}>;

/** Who changed what in the records of a list, newest first, with the old and the new value of each field. */
export function ChangeLogDrawer({ module, view = '', record, onClose }: DrawerProps) {
  const { org } = usePortal();
  const [by, setBy] = useState('');
  const [field, setField] = useState('');
  const [action, setAction] = useState('');
  const [page, setPage] = useState(1);
  const who = useDebounced(by, 300);
  const query = new URLSearchParams(view);
  for (const key of ['sort', 'dir', 'page', 'pageSize']) query.delete(key);
  const asked = { record: record ?? '', by: who, field, action, page: String(page) };
  for (const [key, value] of Object.entries(asked)) if (value) query.set(key, value);
  const changes = useApi<ChangesPage>(withQuery(`${orgApi(org.slug)}/changes/${encodeURIComponent(module.id)}`, query.toString()));
  const pick = (label: string, value: string, set: (value: string) => void, choices: ReadonlyArray<readonly [string, string]>) => (
    <TextField select label={label} value={value} onChange={(e) => { set(e.target.value); setPage(1); }} sx={{ flex: '1 1 140px' }}>
      <MenuItem value="">{t('All')}</MenuItem>
      {choices.map(([key, text]) => <MenuItem key={key} value={key}>{text}</MenuItem>)}
    </TextField>
  );
  const { data } = changes;
  const pages = data ? Math.ceil(data.total / PAGE) : 0;
  return (
    <DetailDrawer open onClose={onClose} title={t('Change log')} subtitle={module.name}>
      <Stack spacing={1.5}>
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
          <TextField label={t('Who')} value={by} onChange={(e) => { setBy(e.target.value); setPage(1); }} sx={{ flex: '1 1 140px' }} />
          {pick(t('What happened'), action, setAction, Object.entries(ACTIONS).map(([key, a]) => [key, t(a.label)] as const))}
          {pick(t('Field'), field, setField, module.fields.map((f) => [f.key, f.label] as const))}
        </Stack>
        {changes.error && <Problem error={changes.error} retry={changes.reload} />}
        {!data && !changes.error && <Loading />}
        {data?.total === 0 && <Alert severity="info">{t('No changes here. The log keeps a year.')}</Alert>}
        {data && data.total > 0 && (
          <Box component="ul" aria-label={t('Changes')} aria-busy={changes.loading} sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {data.items.map((change) => <Change key={change.id} module={module} change={change} />)}
          </Box>
        )}
        {pages > 1 && <Pagination count={pages} page={page} onChange={(_, next) => setPage(next)} sx={{ alignSelf: 'center' }} />}
      </Stack>
    </DetailDrawer>
  );
}

/** A button that opens the change log of the list next to it. */
export function ChangeLogButton({ module, view }: Readonly<{ module: Module; view?: string }>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button color="inherit" startIcon={<History />} onClick={() => setOpen(true)}>{t('Change log')}</Button>
      {open && <ChangeLogDrawer module={module} view={view} onClose={() => setOpen(false)} />}
    </>
  );
}
