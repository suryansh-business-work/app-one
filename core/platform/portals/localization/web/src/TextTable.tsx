/** The texts of one language: filters, search, and what can be done with many at once. */
import { DataTable, notifyError, notifySuccess, t, tn, useConfirm, usePortal, type BulkAction, type DataColumn, type FetchRows } from '@dashapp/platform-ui';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { exportPath, KINDS, reads, readTexts, reviewTexts, SOURCE, type Coverage, type Overview, type State, type TextRow } from './api.ts';
import { ImportDialog } from './ImportDialog.tsx';
import { StateChip } from './parts.tsx';
import { TextDrawer } from './TextDrawer.tsx';
import type { Order } from './useTranslating.ts';

type Props = Readonly<{
  overview: Overview;
  language: string;
  /** The states to choose from, with how each is called here. */
  states: ReadonlyArray<{ state: State; label: string }>;
  /** Starts an AI translation; left out where there is nothing to translate. */
  onTranslate?: (order: Order) => void;
  /** Something changed: the numbers around the table are read again. */
  onChanged: () => void;
  /** Changes to read the table again. */
  version: number;
  /** More buttons of the toolbar. */
  actions?: ReactNode;
}>;

/** The filters of the address (`?state=review&portal=crm&kind=menu&text=<open>`), and how to change them. */
export function useFilters(): [(key: string) => string, (change: Record<string, string>) => void] {
  const [params, setParams] = useSearchParams();
  const set = (change: Record<string, string>) => setParams((now) => {
    const next = new URLSearchParams(now);
    for (const [key, value] of Object.entries(change)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    return next;
  }, { replace: true });
  return [(key) => params.get(key) ?? '', set];
}

export function TextTable({ overview, language, states, onTranslate, onChanged, version, actions }: Props) {
  const { org } = usePortal();
  const confirm = useConfirm();
  const [filter, setFilter] = useFilters();
  const [portal, state, kind, open] = [filter('portal'), filter('state'), filter('kind'), filter('text')];
  const [counts, setCounts] = useState<Coverage | null>(null);
  const [found, setFound] = useState({ q: '', total: 0 });
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [importing, setImporting] = useState(false);
  const reload = useRef<(() => void) | null>(null);
  const source = language === SOURCE;
  const changed = () => { reload.current!(); onChanged(); };

  // `version` makes a new function, which reads the table again.
  const fetchRows = useCallback<FetchRows<TextRow>>(async (query, signal) => {
    const page = await readTexts(org.slug, { language, portal, state, kind, q: query.search.trim() }, query.page, query.pageSize, signal);
    setCounts(page.counts);
    return { rows: page.items, total: page.total };
  }, [org.slug, language, portal, state, kind, version]);

  const columns = useMemo<DataColumn<TextRow>[]>(() => {
    const fixed = { sortable: false, filterable: false } as const;
    const portalName = (id: string) => t(overview.portals.find((p) => p.id === id)?.name ?? id);
    return [
      {
        ...fixed, field: 'text', header: t('English'), hideable: false, minWidth: 220,
        render: (r) => (
          <Box>
            <Typography variant="body2">{source ? r.text : r.wording ?? r.text}</Typography>
            {!source && r.wording && <Typography variant="caption" color="text.secondary">{t('Originally: {{text}}', { text: r.text })}</Typography>}
          </Box>
        ),
      },
      {
        ...fixed, field: 'translation', header: source ? t('Your wording') : t('Translation'), hideable: false, minWidth: 220,
        render: (r) => (
          <Box>
            <Typography variant="body2" dir="auto">{r.translation ? reads(r.translation.value) : '—'}</Typography>
            {r.places > 0 && <Typography variant="caption" color="text.secondary">{tn(r.places, 'Different in {{count}} place', 'Different in {{count}} places')}</Typography>}
          </Box>
        ),
      },
      { ...fixed, field: 'state', header: t('State'), render: (r) => (source && r.state === 'missing' ? null : <StateChip state={r.state} />) },
      { ...fixed, field: 'portals', header: t('Portals'), render: (r) => r.portals.map(portalName).join(', ') },
      { ...fixed, field: 'kinds', header: t('What it is'), hidden: true, render: (r) => r.kinds.map((k) => t(KINDS[k] ?? k)).join(', ') },
      { ...fixed, field: 'updatedBy', header: t('Last changed by'), hidden: true, render: (r) => (r.translation?.origin === 'ai' ? t('AI') : r.translation?.updatedBy) },
    ];
  }, [source, overview.portals]);

  const review = async (body: { ids?: string[]; allOf?: string }, approve: boolean) => {
    const done = await reviewTexts(org.slug, { language, ...body, approve });
    notifySuccess(approve ? tn(done.changed, 'Approved {{count}} text.', 'Approved {{count}} texts.') : tn(done.changed, 'Sent back {{count}} text.', 'Sent back {{count}} texts.'));
    onChanged();
  };
  type Run = BulkAction<TextRow>['run'];
  const onIds = (work: (ids: string[]) => unknown): Run => (selection) => work((selection as Extract<typeof selection, { kind: 'rows' }>).ids);
  const bulk: BulkAction<TextRow>[] = [];
  if (overview.manages) {
    bulk.push(
      { id: 'approve', label: t('Approve'), scopes: ['rows'], run: onIds((ids) => review({ ids }, true)) },
      {
        id: 'back', label: t('Send back'), scopes: ['rows'], destructive: true, run: onIds((ids) => review({ ids }, false)),
        confirm: t('Send these back? What was approved before stays; the rest is missing again.'),
      },
    );
  }
  if (onTranslate) bulk.push({ id: 'ai', label: t('Translate with AI'), scopes: ['rows'], run: onIds((ids) => onTranslate({ language, ids })) });

  const approveAll = async () => {
    const sure = await confirm({
      title: tn(found.total, 'Approve {{count}} text?', 'Approve {{count}} texts?'),
      message: t('Everyone who reads in this language sees them.'), confirmLabel: t('Approve all'),
    });
    if (!sure) return;
    try {
      await review({ allOf: portal || 'all' }, true);
      reload.current!();
    } catch (error) {
      notifyError((error as Error).message);
    }
  };

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
        <Tabs value={state} onChange={(_, value: string) => setFilter({ state: value })} aria-label={t('State')} sx={{ flexGrow: 1 }}>
          <Tab value="" label={t('All ({{count}})', { count: counts?.total ?? 0 })} />
          {states.map((s) => <Tab key={s.state} value={s.state} label={`${s.label} (${counts?.[s.state] ?? 0})`} />)}
        </Tabs>
        <TextField select size="small" label={t('Portal')} value={portal} onChange={(e) => setFilter({ portal: e.target.value })} sx={{ minWidth: 160 }}>
          <MenuItem value="">{t('All portals')}</MenuItem>
          {overview.portals.map((p) => <MenuItem key={p.id} value={p.id}>{t(p.name)}</MenuItem>)}
        </TextField>
        <TextField select size="small" label={t('What it is')} value={kind} onChange={(e) => setFilter({ kind: e.target.value })} sx={{ minWidth: 160 }}>
          <MenuItem value="">{t('Everything')}</MenuItem>
          {Object.entries(KINDS).map(([id, label]) => <MenuItem key={id} value={id}>{t(label)}</MenuItem>)}
        </TextField>
      </Stack>
      <DataTable
        tableId={source ? 'l10n-wording' : 'l10n-texts'}
        ariaLabel={source ? t('Your wording') : t('Texts')}
        columns={columns}
        fetchRows={fetchRows}
        getRowId={(r) => r.id}
        rowLabel={(r) => r.text}
        onRowClick={(r) => setFilter({ text: r.id })}
        bulkActions={bulk}
        refetchRef={reload}
        onQueryChange={(query, total) => setFound({ q: query.search.trim(), total })}
        savedViews={false}
        exportFormats={[]}
        searchPlaceholder={t('Search the texts')}
        emptyText={t('No text matches.')}
        toolbarActions={(
          <>
            {overview.manages && state === 'review' && !kind && !found.q && found.total > 0 && (
              <Button size="small" variant="outlined" onClick={() => void approveAll()}>{t('Approve all {{count}}', { count: found.total })}</Button>
            )}
            <Button size="small" color="inherit" onClick={() => setImporting(true)}>{t('Import')}</Button>
            <Button size="small" color="inherit" aria-haspopup="menu" onClick={(e) => setMenu(e.currentTarget)}>{t('Export')}</Button>
            {actions}
          </>
        )}
      />
      <Menu open={menu !== null} anchorEl={menu} onClose={() => setMenu(null)}>
        {(['csv', 'json'] as const).map((format) => (
          <MenuItem key={format} component="a" href={exportPath(org.slug, { language, portal, state, kind, q: found.q }, format)} download onClick={() => setMenu(null)}>
            {format === 'csv' ? t('Table (CSV)') : t('JSON')}
          </MenuItem>
        ))}
      </Menu>
      {importing && <ImportDialog language={overview.languages.find((l) => l.code === language)!} manages={overview.manages} onClose={() => setImporting(false)} onDone={changed} />}
      {open && <TextDrawer key={`${open}/${language}`} id={open} languages={overview.languages} language={language} manages={overview.manages} onClose={() => setFilter({ text: '' })} onChanged={changed} />}
    </Stack>
  );
}
